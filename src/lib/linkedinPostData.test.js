import { describe, expect, test } from "bun:test";
import { linkedInPostUrn, parseLinkedInEmbedPage } from "./linkedinPostData";

const page = (media) => `
<article class="main-feed-activity-embed-card" data-activity-urn="urn:li:activity:99">
<div role="img" aria-label="View profile for Jeetu Patel" data-delayed-url="https://media.licdn.com/dms/image/v2/x/profile-displayphoto-shrink_400_400/a?e=1&amp;t=2"></div>
<a class="x" href="https://www.linkedin.com/in/jeetupatel?trk=1" data-tracking-control-name="public_post_embed_feed-actor-name"> Jeetu Patel </a>
<time class="flex-none"> 6mo <span></span></time>
<p class="t" data-test-id="main-feed-activity-embed-card__commentary">Hello <a href="#">Cisco</a> &amp; friends.
Second line</p>
${media}
<div data-test-id="main-feed-activity-embed-card__social-actions"><a data-num-reactions="4246"></a><a data-num-comments="207"></a>
<img data-delayed-url="https://media.licdn.com/dms/image/v2/later.jpg"></div>
</article>`;

describe("iPhone LinkedIn card", () => {
  test("a video post keeps its best playable video", () => {
    const d = parseLinkedInEmbedPage(page(`<video data-sources="[{&quot;src&quot;:&quot;https://dms.licdn.com/v/low?e=1&amp;t=a&quot;,&quot;type&quot;:&quot;video/mp4&quot;,&quot;data-bitrate&quot;:100},{&quot;src&quot;:&quot;https://dms.licdn.com/v/high?e=1&amp;t=b&quot;,&quot;type&quot;:&quot;video/mp4&quot;,&quot;data-bitrate&quot;:900}]" data-poster-url="https://media.licdn.com/p.jpg?e=1&amp;t=c" data-aspect-ratio="1.7777778" playsinline></video>`), "x");
    expect(d.media).toEqual({ type: "video", src: "https://dms.licdn.com/v/high?e=1&t=b", poster: "https://media.licdn.com/p.jpg?e=1&t=c", aspectRatio: 1.7777778 });
    expect(d.author).toBe("Jeetu Patel");
    expect(d.authorUrl).toBe("https://www.linkedin.com/in/jeetupatel?trk=1");
    expect(d.avatar).toBe("https://media.licdn.com/dms/image/v2/x/profile-displayphoto-shrink_400_400/a?e=1&t=2");
    expect(d.timeAgo).toBe("6mo");
    expect(d.text).toBe("Hello Cisco & friends.\nSecond line");
    expect(d.reactions).toBe(4246);
    expect(d.comments).toBe(207);
    expect(d.permalink).toBe("https://www.linkedin.com/feed/update/urn:li:activity:99");
  });

  test("a picture post shows only its own pictures", () => {
    const d = parseLinkedInEmbedPage(page(`<ul><li><img data-delayed-url="https://media.licdn.com/dms/image/v2/a/feedshare-shrink_800/1?e=1&amp;t=x" data-ghost-url="https://static.licdn.com/g"></li><li><img data-delayed-url="https://evil.com/x.jpg"></li></ul>`), "x");
    expect(d.media).toEqual({ type: "images", images: ["https://media.licdn.com/dms/image/v2/a/feedshare-shrink_800/1?e=1&t=x"] });
  });

  test("a text-only post has no media, and other pages give nothing", () => {
    expect(parseLinkedInEmbedPage(page(""), "x").media.type).toBe("none");
    expect(parseLinkedInEmbedPage("<html>Sign in</html>", "x")).toBe(null);
  });

  test("finds the post id in the links people share", () => {
    expect(linkedInPostUrn("https://www.linkedin.com/posts/jeetupatel_6-years-ago-ugcPost-7475788133800890368-IlGD/?utm_source=x")).toBe("urn:li:ugcPost:7475788133800890368");
    expect(linkedInPostUrn("https://www.linkedin.com/posts/colby_honestly-share-7484839640420511744-uSVR/")).toBe("urn:li:share:7484839640420511744");
    expect(linkedInPostUrn("https://www.linkedin.com/feed/update/urn:li:activity:123/")).toBe("urn:li:activity:123");
    expect(linkedInPostUrn("https://www.linkedin.com/in/someone")).toBe(null);
    expect(linkedInPostUrn("https://evil.com/feed/update/urn:li:activity:123")).toBe(null);
  });
});
