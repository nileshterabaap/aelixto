import { useEffect, useRef, useState } from 'react';
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { imageFilesFromTransfer, insertedStickerFile, nativeStickerFile } from '@/lib/keyboardSticker';

// Declare the new native contract here too: installed local-package copies can
// predate the native source until Capacitor sync runs for the next phone build.
const NativeInput = registerPlugin<{
  updateChatInput(options: { editorId: string; x: number; y: number; width: number; height: number; value: string }): Promise<void>;
  hideChatInput(options: { editorId: string }): Promise<void>;
  addListener(name: 'chatInput', callback: (event: { editorId: string; kind: string; value?: string; base64?: string; mimeType?: string }) => void): Promise<PluginListenerHandle>;
}>('GamNative');

interface Props {
  value: string;
  onChange: (value: string) => void;
  onImage: (file: File) => void;
  onSend: (value?: string) => void;
  onFocus: () => void;
  onError: () => void;
  conversationId: string;
}

/** Rich WebKit input receives Genmoji as images. Android uses a native input
 * connection so Emoji Kitchen also works with older WebView versions. */
export function ChatKeyboardInput(props: Props) {
  const editor = useRef<HTMLDivElement>(null);
  const current = useRef(props);
  current.current = props;
  const [nativeReady, setNativeReady] = useState(false);
  const editorId = useRef(crypto.randomUUID()).current;

  useEffect(() => {
    if (editor.current && editor.current.innerText !== props.value) editor.current.textContent = props.value;
  }, [props.value]);

  useEffect(() => {
    const el = editor.current;
    if (!el) return;
    let active = true;
    const images = new WeakSet<HTMLImageElement>();
    const captureImages = () => {
      for (const image of el.querySelectorAll('img')) {
        if (images.has(image)) continue;
        images.add(image);
        void insertedStickerFile(image).then(file => { if (active) current.current.onImage(file); })
          .catch(() => { if (active) current.current.onError(); }).finally(() => image.remove());
      }
    };
    const beforeInput = (event: InputEvent) => {
      const files = imageFilesFromTransfer(event.dataTransfer);
      if (files.length) {
        event.preventDefault();
        files.forEach(file => current.current.onImage(file));
      }
    };
    el.addEventListener('beforeinput', beforeInput);
    const observer = new MutationObserver(captureImages);
    observer.observe(el, { childList: true, subtree: true });
    return () => { active = false; observer.disconnect(); el.removeEventListener('beforeinput', beforeInput); };
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
    let cancelled = false;
    let frame = 0;
    let last = '';
    let busy = false;
    let listener: PluginListenerHandle | undefined;
    const update = async () => {
      const el = editor.current;
      if (!el || cancelled) return;
      const rect = el.getBoundingClientRect();
      const options = { editorId, x: rect.x, y: rect.y, width: rect.width, height: rect.height, value: current.current.value };
      const signature = JSON.stringify(options);
      if (!busy && signature !== last) {
        busy = true;
        try {
          await NativeInput.updateChatInput(options);
          last = signature;
          if (!cancelled) setNativeReady(true);
        } catch { cancelled = true; /* Old phone builds keep the web input without repeated bridge calls. */ }
        finally { busy = false; }
      }
      if (!cancelled) frame = requestAnimationFrame(update);
    };
    void (async () => {
      try {
        listener = await NativeInput.addListener('chatInput', event => {
          if (cancelled || event.editorId !== editorId) return;
          if (event.kind === 'text') current.current.onChange(event.value ?? '');
          if (event.kind === 'send') current.current.onSend(event.value);
          if (event.kind === 'focus') current.current.onFocus();
          if (event.kind === 'error') current.current.onError();
          if (event.kind === 'image') {
            try { current.current.onImage(nativeStickerFile(event.base64 ?? '', event.mimeType ?? '')); }
            catch { current.current.onError(); }
          }
        });
        if (!cancelled) void update();
        else await listener.remove();
      } catch { /* Feature unavailable on an older installed app. */ }
    })();
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      void listener?.remove();
      void NativeInput.hideChatInput({ editorId }).catch(() => {});
    };
  }, [editorId]);

  return <div className="relative flex-1 min-w-0">
    <div ref={editor} role="textbox" aria-label="Type a message..." aria-multiline="false" aria-hidden={nativeReady || undefined}
      contentEditable={!nativeReady} suppressContentEditableWarning
      data-placeholder="Type a message..."
      className={`h-10 w-full overflow-hidden whitespace-pre-wrap rounded-md border border-input bg-background px-3 py-2 text-base ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:text-sm empty:before:content-[attr(data-placeholder)] empty:before:text-muted-foreground [&_img]:h-6 [&_img]:inline ${nativeReady ? 'text-transparent before:invisible' : ''}`}
      onInput={event => props.onChange(event.currentTarget.innerText.replace(/\n$/, ''))}
      onFocus={props.onFocus} autoCorrect="on" autoCapitalize="sentences" spellCheck
      inputMode="text" enterKeyHint="send" data-form-type="other" data-lpignore="true"
      onKeyDown={event => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); props.onSend(); }
      }}
      onPaste={event => {
        const files = imageFilesFromTransfer(event.clipboardData);
        event.preventDefault();
        if (files.length) files.forEach(props.onImage);
        else document.execCommand('insertText', false, event.clipboardData.getData('text/plain'));
      }}
      onDrop={event => {
        event.preventDefault();
        imageFilesFromTransfer(event.dataTransfer).forEach(props.onImage);
      }}
    />
  </div>;
}