import { useEffect } from "react";
import { inviteStoreUrl } from "@/lib/inviteReferral";
import { isValidUsername } from "@/lib/usernameRules";
import { Button } from "@/components/ui/button";

const IOS_STORE_URL = "https://apps.apple.com/in/app/aelixto/id6824479481";

export default function Launch() {
  const incomingRef = new URLSearchParams(window.location.search).get("ref");
  const ref = incomingRef && isValidUsername(incomingRef) ? incomingRef : null;

  useEffect(() => {
    // Invite links on phones go straight to the store page.
    if (!ref) return;
    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    if (/Android/i.test(ua)) window.location.replace(inviteStoreUrl(ref));
    else if (ios) window.location.replace(IOS_STORE_URL);
  }, [ref]);

  useEffect(() => {
    document.title = "Get the Aelixto App";
    const robots = document.createElement("meta");
    robots.name = "robots"; robots.content = "noindex";
    document.head.appendChild(robots);
    return () => { robots.remove(); };
  }, []);

  return (
    <main className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center px-6 py-14 text-center">
      <img src="/app-icon.png" alt="Aelixto" className="h-24 w-24 rounded-3xl shadow-sm" />

      <h1 className="mt-8 text-4xl font-extrabold leading-tight tracking-tight md:text-5xl">
        Get the Aelixto App
      </h1>
      <p className="mt-3 text-lg text-muted-foreground">Available on iOS and Android.</p>

      <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
        <a href={inviteStoreUrl(ref)} target="_blank" rel="noopener noreferrer"
          className="inline-flex items-center gap-3 rounded-2xl bg-foreground px-5 py-3 text-background transition-transform active:scale-95">
          <svg viewBox="0 0 24 24" className="h-7 w-7" fill="currentColor" aria-hidden="true"><path d="M3.6 1.8 13.8 12 3.6 22.2c-.4-.2-.6-.6-.6-1.1V2.9c0-.5.2-.9.6-1.1Zm11.3 11.3 2.4 2.4-11 6.3 8.6-8.7Zm3.6-3.6 2.8 1.6c.8.5.8 1.3 0 1.8l-2.8 1.6-2.6-2.5 2.6-2.5ZM6.3 2.2l11 6.3-2.4 2.4-8.6-8.7Z"/></svg>
          <span className="text-left leading-tight"><span className="block text-xs opacity-80">Available on</span><span className="block text-lg font-semibold">Play Store</span></span>
        </a>
        <Button asChild className="h-auto gap-3 rounded-2xl bg-foreground px-5 py-3 text-background hover:bg-foreground/90">
          <a href={IOS_STORE_URL} target="_blank" rel="noopener noreferrer">
            <svg viewBox="0 0 24 24" className="h-7 w-7" fill="currentColor" aria-hidden="true"><path d="M16.4 12.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9-1.7 0-3.3 1-4.2 2.6-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8 1.6 0 2 .8 3.4.8 1.4 0 2.3-1.3 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9 0 0-2.7-1-2.7-4.1ZM13.9 4.9c.7-.9 1.2-2 1.1-3.2-1 0-2.3.7-3 1.6-.7.8-1.3 2-1.1 3.1 1.1.1 2.3-.6 3-1.5Z"/></svg>
            <span className="text-left leading-tight"><span className="block text-xs">Download on</span><span className="block text-lg font-semibold">App Store</span></span>
          </a>
        </Button>
      </div>
    </main>
  );
}
