package com.aelixto.gamnative;

import android.app.Activity;
import android.content.Context;
import android.graphics.Color;
import android.text.Editable;
import android.text.TextWatcher;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.view.inputmethod.InputMethodManager;
import android.webkit.WebView;
import android.widget.FrameLayout;
import androidx.appcompat.widget.AppCompatEditText;
import androidx.core.view.inputmethod.EditorInfoCompat;
import androidx.core.view.inputmethod.InputConnectionCompat;
import com.getcapacitor.JSObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Only the existing message field is native; image upload and sending stay in JS. */
final class ChatKeyboardInput extends AppCompatEditText {
    interface Events { void emit(JSObject event); }
    private static final int MAX_BYTES = 5 * 1024 * 1024;
    private final Events events;
    private final String editorId;
    private final ExecutorService reads = Executors.newSingleThreadExecutor();
    private volatile boolean closed;
    private boolean settingText;
    private String lastJsValue;

    ChatKeyboardInput(Activity activity, String id, Events events) {
        super(activity);
        this.editorId = id;
        this.events = events;
        setSingleLine(true);
        setTextSize(16);
        setTextColor(Color.rgb(15, 23, 42));
        setHintTextColor(Color.rgb(100, 116, 139));
        setHint("Type a message...");
        setContentDescription("Type a message...");
        setBackgroundColor(Color.TRANSPARENT);
        setPadding(dp(12), 0, dp(12), 0);
        setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        setImeOptions(EditorInfo.IME_ACTION_SEND | EditorInfo.IME_FLAG_NO_EXTRACT_UI);
        if (android.os.Build.VERSION.SDK_INT >= 26) setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        addTextChangedListener(new TextWatcher() {
            public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            public void onTextChanged(CharSequence s, int start, int before, int count) {
                if (!settingText) emit("text", "value", s.toString());
            }
            public void afterTextChanged(Editable s) {}
        });
        setOnFocusChangeListener((view, focus) -> { if (focus) emit("focus", null, null); });
        setOnEditorActionListener((view, action, event) -> {
            if (action == EditorInfo.IME_ACTION_SEND) {
                String value = getText().toString();
                if (!value.trim().isEmpty()) {
                    emit("send", "value", value);
                    settingText = true;
                    setText("");
                    lastJsValue = "";
                    settingText = false;
                }
                return true;
            }
            return false;
        });
    }

    String id() { return editorId; }
    private int dp(float value) { return Math.round(value * getResources().getDisplayMetrics().density); }

    void update(WebView webView, double x, double y, double width, double height, String value) {
        if (closed) return;
        int[] web = new int[2];
        int[] host = new int[2];
        webView.getLocationOnScreen(web);
        View parent = (View) getParent();
        if (parent == null) return;
        parent.getLocationOnScreen(host);
        FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(dp((float) width), dp((float) height));
        params.leftMargin = web[0] - host[0] + dp((float) x);
        params.topMargin = web[1] - host[1] + dp((float) y);
        setLayoutParams(params);
        if (!value.equals(lastJsValue)) {
            // Native edits are authoritative. Only seed the initial text or
            // clear after Send; an older JS echo must not replace newer typing.
            boolean apply = lastJsValue == null || value.isEmpty();
            lastJsValue = value;
            if (apply && !getText().toString().equals(value)) {
                settingText = true;
                setText(value);
                setSelection(length());
                settingText = false;
            }
        }
    }

    @Override public InputConnection onCreateInputConnection(EditorInfo info) {
        InputConnection original = super.onCreateInputConnection(info);
        if (original == null) return null;
        EditorInfoCompat.setContentMimeTypes(info, new String[]{"image/png", "image/jpeg", "image/gif", "image/webp"});
        return InputConnectionCompat.createWrapper(original, info, (content, flags, options) -> {
            if (closed || !"content".equals(content.getContentUri().getScheme())) return false;
            String type = getContext().getContentResolver().getType(content.getContentUri());
            if (type == null || !(type.equals("image/png") || type.equals("image/jpeg") || type.equals("image/gif") || type.equals("image/webp"))) return false;
            boolean permission = (flags & InputConnectionCompat.INPUT_CONTENT_GRANT_READ_URI_PERMISSION) != 0;
            try { if (permission) content.requestPermission(); }
            catch (Exception error) { emit("error", null, null); return false; }
            reads.execute(() -> {
                try (InputStream stream = getContext().getContentResolver().openInputStream(content.getContentUri());
                     ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                    if (stream == null) throw new IllegalArgumentException("No sticker data");
                    byte[] buffer = new byte[8192];
                    int count;
                    while ((count = stream.read(buffer)) != -1) {
                        if (output.size() + count > MAX_BYTES) throw new IllegalArgumentException("Sticker too large");
                        output.write(buffer, 0, count);
                    }
                    if (output.size() == 0) throw new IllegalArgumentException("Empty sticker");
                    JSObject payload = base("image");
                    payload.put("base64", Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP));
                    payload.put("mimeType", type);
                    post(() -> { if (!closed) events.emit(payload); });
                } catch (Exception error) { post(() -> emit("error", null, null)); }
                finally { if (permission) { try { content.releasePermission(); } catch (Exception ignored) {} } }
            });
            return true;
        });
    }

    private JSObject base(String kind) {
        JSObject event = new JSObject();
        event.put("editorId", editorId);
        event.put("kind", kind);
        return event;
    }
    private void emit(String kind, String key, String value) {
        if (closed) return;
        JSObject event = base(kind);
        if (key != null) event.put(key, value);
        events.emit(event);
    }
    void close() {
        closed = true;
        if (hasFocus()) {
            InputMethodManager keyboard = (InputMethodManager) getContext().getSystemService(Context.INPUT_METHOD_SERVICE);
            if (keyboard != null) keyboard.hideSoftInputFromWindow(getWindowToken(), 0);
        }
        clearFocus();
        if (getParent() instanceof ViewGroup) ((ViewGroup) getParent()).removeView(this);
        reads.shutdown();
    }
}