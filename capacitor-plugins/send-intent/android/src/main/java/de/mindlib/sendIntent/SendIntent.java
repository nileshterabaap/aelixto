package de.mindlib.sendIntent;

import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.apache.commons.io.IOUtils;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;

@CapacitorPlugin()
public class SendIntent extends Plugin {

    private static final String CONSUMED_EXTRA = "aelixto.share.consumed";

    // The share waiting to be read by the app. Capacitor never calls
    // setIntent(), so getIntent() keeps returning the launch intent: a share
    // that arrives while the app is already open only shows up in
    // handleOnNewIntent and has to be remembered here.
    private Intent pendingShare;
    private boolean launchIntentChecked;

    private static boolean isShare(Intent intent) {
        if (intent == null || intent.getType() == null) return false;
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return false;
        if (intent.getBooleanExtra(CONSUMED_EXTRA, false)) return false;
        String action = intent.getAction();
        return Intent.ACTION_SEND.equals(action) || Intent.ACTION_SEND_MULTIPLE.equals(action);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (!isShare(intent)) return;
        pendingShare = intent;
        // Tell the already-running app straight away; on a cold start the page
        // is not loaded yet and reads the share itself once it is.
        bridge.triggerWindowJSEvent("sendIntentReceived");
    }

    /** Returns the waiting share once, then forgets it. */
    private Intent takePendingShare() {
        if (!launchIntentChecked) {
            launchIntentChecked = true;
            Intent launch = bridge.getActivity().getIntent();
            if (pendingShare == null && isShare(launch)) pendingShare = launch;
        }
        Intent intent = pendingShare;
        pendingShare = null;
        if (intent != null) intent.putExtra(CONSUMED_EXTRA, true);
        return intent;
    }

    @PluginMethod
    public void checkSendIntentReceived(PluginCall call) {
        Intent intent = takePendingShare();
        if (intent == null) {
            call.reject("No processing needed");
            return;
        }
        String action = intent.getAction();
        String type = intent.getType();
        if (Intent.ACTION_SEND.equals(action)) {
            JSObject ret = readItemAt(intent, type, 0);
            ret.put("fresh", true);
            call.resolve(ret);
        } else {
            JSObject ret = readItemAt(intent, type, 0);
            List additionalItems = new ArrayList<JSObject>();

            if (intent.getClipData() != null) {
                for (int index = 1; index < intent.getClipData().getItemCount(); index++) {
                    additionalItems.add(readItemAt(intent, type, index));
                }
            }
            ret.put("additionalItems", new JSArray(additionalItems));
            ret.put("fresh", true);
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void finish(PluginCall call) {
        bridge.getActivity().finish();
    }

    private JSObject readItemAt(Intent intent, String type, int index) {
        JSObject ret = new JSObject();
        String title = intent.getStringExtra(Intent.EXTRA_SUBJECT);
        Uri uri = null;

        if (intent.getClipData() != null && intent.getClipData().getItemAt(index) != null)
            uri = intent.getClipData().getItemAt(index).getUri();

        String url = null;

        //Handling web links as url
        if ("text/plain".equals(type) && intent.getStringExtra(Intent.EXTRA_TEXT) != null) {
            url = intent.getStringExtra(Intent.EXTRA_TEXT);
        }
        //Handling files as url
        else if (uri != null) {
            final Uri copyfileUri = copyfile(uri);
            url = (copyfileUri != null) ? copyfileUri.toString() : null;
        }

        if (title == null && uri != null)
            title = readFileName(uri);

        ret.put("title", title);
        ret.put("description", null);
        ret.put("type", type);
        ret.put("url", url);
        return ret;
    }

    public String readFileName(Uri uri) {
        Cursor returnCursor =
                getContext().getContentResolver().query(uri, null, null, null, null);
        /*
         * Get the column indexes of the data in the Cursor,
         * move to the first row in the Cursor, get the data,
         * and display it.
         */
        returnCursor.moveToFirst();
        return returnCursor.getString(returnCursor.getColumnIndex(OpenableColumns.DISPLAY_NAME));
    }

    Uri copyfile(Uri uri) {
        final String fileName = readFileName(uri);
        File file = new File(getContext().getFilesDir(), fileName);

        try (FileOutputStream outputStream = getContext().openFileOutput(fileName, Context.MODE_PRIVATE);
             InputStream inputStream = getContext().getContentResolver().openInputStream(uri)) {
            IOUtils.copy(inputStream, outputStream);
            return Uri.fromFile(file);
        } catch (FileNotFoundException fileNotFoundException) {
            fileNotFoundException.printStackTrace();
        } catch (IOException ioException) {
            ioException.printStackTrace();
        }
        return null;
    }

}
