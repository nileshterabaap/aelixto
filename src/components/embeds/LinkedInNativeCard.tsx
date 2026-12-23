import { useEffect, useState } from "react";
import { MessageCircle, ThumbsUp } from "lucide-react";
import linkedinIcon from "@/assets/platforms/linkedin.svg";
import { OgCardFallback } from "@/components/OgCardFallback";
import { supabase } from "@/integrations/supabase/client";
import { formatCompactCount } from "@/lib/formatCount";
import { fetchLinkedInPost, getCachedLinkedInPost, type LinkedInPostData } from "@/lib/linkedinPostData";

const COLLAPSED_CHARS = 280;

/** LinkedIn-style post card drawn by the app itself (iPhone app only). */
export function LinkedInNativeCard({ data }: { data: LinkedInPostData }) {
  const [expanded, setExpanded] = useState(false);
  const [slide, setSlide] = useState(0);
  const { media } = data;
  const long = data.text.length > COLLAPSED_CHARS;
  const shown = long && !expanded ? `${data.text.slice(0, COLLAPSED_CHARS).trimEnd()}…` : data.text;

  return (
    <div className="w-full bg-card text-foreground" data-embed-status="ready">
      <a href={data.authorUrl || data.permalink} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2.5 px-4 pt-3">
        <img
          src={data.avatar || linkedinIcon}
          alt=""
          className="h-10 w-10 shrink-0 rounded-full bg-muted object-cover"
          onError={(e) => { (e.currentTarget as HTMLImageElement).src = linkedinIcon; }}
        />
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-sm font-semibold">{data.author || "LinkedIn"}</div>
          {data.timeAgo ? <div className="truncate text-xs text-muted-foreground">{data.timeAgo}</div> : null}
        </div>
        <img src={linkedinIcon} alt="LinkedIn" className="h-6 w-6 shrink-0" />
      </a>

      {data.text ? (
        <div className="px-4 pt-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words select-text">
          {shown}
          {long ? (
            <button type="button" onClick={() => setExpanded((v) => !v)} className="ml-1 font-medium text-muted-foreground">
              {expanded ? "less" : "more"}
            </button>
          ) : null}
        </div>
      ) : null}

      {media.type !== "none" ? (
        <div className="relative mt-3 w-full overflow-hidden bg-muted">
          {media.type === "video" ? (
            <video
              src={media.src}
              poster={media.poster || undefined}
              controls
              playsInline
              preload="metadata"
              className="block w-full bg-muted object-contain"
              style={{ aspectRatio: media.aspectRatio ? String(media.aspectRatio) : undefined, maxHeight: 640 }}
            />
          ) : media.images.length === 1 ? (
            <img src={media.images[0]} alt="" className="block w-full object-contain" style={{ maxHeight: 640 }} loading="lazy" />
          ) : (
            <>
              <div
                className="flex w-full snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                onScroll={(e) => {
                  const el = e.currentTarget;
                  setSlide(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
                }}
              >
                {media.images.map((src, i) => (
                  <img
                    key={src + i}
                    src={src}
                    alt=""
                    className="block w-full shrink-0 snap-center object-contain"
                    style={{ maxHeight: 640 }}
                    loading={i === 0 ? "eager" : "lazy"}
                  />
                ))}
              </div>
              <div className="pointer-events-none absolute right-2 top-2 rounded-full bg-background/85 px-2 py-0.5 text-xs font-medium">
                {slide + 1}/{media.images.length}
              </div>
            </>
          )}
        </div>
      ) : null}

      <a
        href={data.permalink}
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center gap-4 px-4 py-2.5 text-xs text-muted-foreground"
      >
        {data.reactions !== null ? (
          <span className="inline-flex items-center gap-1">
            <ThumbsUp className="h-3.5 w-3.5" />
            {formatCompactCount(data.reactions)}
          </span>
        ) : null}
        {data.comments !== null ? (
          <span className="inline-flex items-center gap-1">
            <MessageCircle className="h-3.5 w-3.5" />
            {formatCompactCount(data.comments)}
          </span>
        ) : null}
        <span className="ml-auto font-medium">View on LinkedIn</span>
      </a>
    </div>
  );
}

/** What shows if LinkedIn can't be read at all: the post's saved picture and title, never a blank box. */
function LinkedInLinkCard({ url, postId }: { url: string; postId?: string | null }) {
  const [saved, setSaved] = useState<{ title: string | null; image: string | null }>({ title: null, image: null });
  useEffect(() => {
    if (!postId) return;
    let cancelled = false;
    supabase
      .from("posts")
      .select("title, preview_title, thumbnail_url, preview_image_url")
      .eq("id", postId)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled || !data) return;
        setSaved({ title: data.title || data.preview_title || null, image: data.thumbnail_url || data.preview_image_url || null });
      });
    return () => { cancelled = true; };
  }, [postId]);
  return (
    <div data-embed-status="ready">
      <OgCardFallback url={url} platform="LinkedIn" title={saved.title || undefined} image={saved.image || undefined} />
    </div>
  );
}

/** iPhone app: reads the LinkedIn post and draws it, instead of LinkedIn's frame. */
export function LinkedInNativeEmbed({ url, postId }: { url: string; postId?: string | null }) {
  const [data, setData] = useState<LinkedInPostData | null>(() => getCachedLinkedInPost(url));
  const [tried, setTried] = useState(() => !!data);

  useEffect(() => {
    let cancelled = false;
    const cached = getCachedLinkedInPost(url);
    if (cached) {
      setData(cached);
      setTried(true);
      return;
    }
    setData(null);
    setTried(false);
    fetchLinkedInPost(url).then((d) => {
      if (cancelled) return;
      setData(d);
      setTried(true);
    });
    return () => { cancelled = true; };
  }, [url]);

  if (data) return <LinkedInNativeCard data={data} />;
  if (!tried) return <div data-embed-status="loading" className="w-full" style={{ minHeight: 320 }} />;
  return <LinkedInLinkCard url={url} postId={postId} />;
}
