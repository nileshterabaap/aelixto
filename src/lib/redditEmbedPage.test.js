import { describe, expect, test } from "bun:test";
import { parseRedditEmbedPage, toRedditEmbedPageUrl } from "./redditEmbedPage";

const ctx = (type, extra = "") =>
  `data-faceplate-tracking-context="{&quot;post&quot;:{&quot;url&quot;:&quot;https://v.redd.it/x&quot;,&quot;nsfw&quot;:false,&quot;created_timestamp&quot;:1797675084684,&quot;type&quot;:&quot;${type}&quot;${extra}},&quot;subreddit&quot;:{&quot;name&quot;:&quot;sipsteaindia&quot;}}"`;

const page = (type, media) => `
<div id="embed-container">
<embed-event-handler link="https://www.reddit.com/r/SipsTeaIndia/comments/1yoki25/bros_flirting_skill/" id="t3_1"></embed-event-handler>
<faceplate-tracker ${ctx(type)}><img alt="subreddit icon" src="https://styles.redditmedia.com/icon.jpg?width=64&amp;s=1"></faceplate-tracker>
<a data-testid="subreddit-name"><faceplate-tracker> SipsTeaIndia </faceplate-tracker></a>
<a href="https://www.reddit.com/user/Aapka-pyara-babu/?utm=1">Aapka-pyara-babu</a>
<a id="embed-title"><h1>Bro&#39;s flirting skill</h1></a>
<a><span>View on Reddit</span></a>
<shreddit-aspect-ratio style="--aspect-ratio: 0.5;">${media}</shreddit-aspect-ratio>
<a data-testid="upvote"><faceplate-number number="8934" pretty></faceplate-number> upvotes</a>
<a data-testid="comments"><span>Comment</span></a>
</div>`;

describe("iPhone Reddit card from Reddit's public post page", () => {
  test("a video post keeps its playable video, not just a picture", () => {
    const d = parseRedditEmbedPage(
      page("video", `<shreddit-player src="https://v.redd.it/x/HLSPlaylist.m3u8?f=sd&amp;a=1" poster="https://external-preview.redd.it/p.jpeg?width=640&amp;s=2"><img alt="media poster" src="https://external-preview.redd.it/p.jpeg?width=640&amp;s=2"></shreddit-player><template slot="error"><img src="https://external-preview.redd.it/err.jpeg"></template>`),
      "https://www.reddit.com/r/SipsTeaIndia/comments/1yoki25/",
    );
    expect(d.media).toEqual({ type: "video", hlsUrl: "https://v.redd.it/x/HLSPlaylist.m3u8?f=sd&a=1", poster: "https://external-preview.redd.it/p.jpeg?width=640&s=2", width: 500, height: 1000 });
    expect(d.title).toBe("Bro's flirting skill");
    expect(d.subreddit).toBe("SipsTeaIndia");
    expect(d.author).toBe("Aapka-pyara-babu");
    expect(d.score).toBe(8934);
    expect(d.numComments).toBe(null);
    expect(d.selftext).toBe("");
    expect(d.permalink).toBe("https://www.reddit.com/r/SipsTeaIndia/comments/1yoki25/bros_flirting_skill/");
    expect(d.subredditIcon).toBe("https://styles.redditmedia.com/icon.jpg?width=64&s=1");
  });

  test("a picture post shows its picture once", () => {
    const img = "https://cf.preview.redd.it/a.png?width=640&amp;s=3";
    const d = parseRedditEmbedPage(page("image", `<faceplate-img src="${img}"></faceplate-img><img class="x" src="${img}"><img class="y" src="${img}">`), "x");
    expect(d.media.type).toBe("images");
    expect(d.media.images.map((i) => i.url)).toEqual(["https://cf.preview.redd.it/a.png?width=640&s=3"]);
  });

  test("a text post keeps its words without Reddit's buttons", () => {
    const d = parseRedditEmbedPage(page("text", `<p>Hello there</p><span>Read more</span>`), "x");
    expect(d.media.type).toBe("none");
    expect(d.selftext).toBe("Hello there");
  });

  test("removed posts and other pages give nothing, so the link card shows", () => {
    expect(parseRedditEmbedPage("<html>Blocked</html>", "x")).toBe(null);
    expect(parseRedditEmbedPage(page("text", "This post was removed"), "x")).toBe(null);
  });

  test("builds the public page address only for Reddit post links", () => {
    expect(toRedditEmbedPageUrl("https://www.reddit.com/r/SipsTeaIndia/comments/1yoki25/bros_flirting_skill/?share_id=1")).toBe("https://embed.reddit.com/r/SipsTeaIndia/comments/1yoki25/?showmedia=true");
    expect(toRedditEmbedPageUrl("https://www.reddit.com/r/s/s/3zNCVHyoJT")).toBe(null);
    expect(toRedditEmbedPageUrl("https://evil.com/r/a/comments/b/")).toBe(null);
  });
});
