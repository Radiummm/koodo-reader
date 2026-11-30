import { useEffect, useState } from "react";
import type { CSSProperties, DragEventHandler, MouseEventHandler } from "react";
import JSZip from "jszip";
import Book from "../../models/Book";
import BookUtil from "../../utils/file/bookUtil";
import "./bookSpine.css";

type Props = {
  title: string;
  bookKey: string;
  book?: Book;
  cover?: string;
  isOffline?: boolean;
  selected?: boolean;
  dropTarget?: boolean;
  onClick: MouseEventHandler<HTMLButtonElement>;
  onContextMenu: MouseEventHandler<HTMLButtonElement>;
  onDragStart: DragEventHandler<HTMLButtonElement>;
  onDragOver: DragEventHandler<HTMLButtonElement>;
  onDragEnter: DragEventHandler<HTMLButtonElement>;
  onDragLeave: DragEventHandler<HTMLButtonElement>;
  onDrop: DragEventHandler<HTMLButtonElement>;
};

const countCache = new Map<string, Promise<number>>();
let countQueue: Promise<unknown> = Promise.resolve();
const maxCharacters = 700_000;
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const heights = [140, 146, 138, 144, 141, 136, 143, 139, 145, 142, 137, 144];

function countCharacters(text: string) {
  return text.replace(/\s/g, "").length;
}

async function readCharacterCount(book: Book, format: string) {
  const bytes = await BookUtil.fetchBook(book.key, format, true, book.path);
  if (!(bytes instanceof ArrayBuffer)) return 0;
  if (format === "txt" || format === "md") {
    let decoder: TextDecoder;
    try {
      decoder = new TextDecoder(book.charset || "utf-8");
    } catch {
      decoder = new TextDecoder();
    }
    return countCharacters(decoder.decode(bytes));
  }

  const zip = await JSZip.loadAsync(bytes);
  const readXml = async (path: string) => {
    const xml = await zip.file(path)?.async("string");
    return xml ? new DOMParser().parseFromString(xml, "application/xml") : null;
  };
  const container = await readXml("META-INF/container.xml");
  const packagePath = container
    ?.getElementsByTagNameNS("*", "rootfile")[0]
    ?.getAttribute("full-path");
  if (!packagePath) return 0;
  const epub = await readXml(packagePath);
  if (!epub) return 0;
  const base = new URL(packagePath, "https://epub.invalid/");
  const manifest = new Map(
    Array.from(epub.getElementsByTagNameNS("*", "item"))
      .filter((item) => ["application/xhtml+xml", "text/html"].includes(item.getAttribute("media-type") || ""))
      .map((item) => [item.getAttribute("id"), item.getAttribute("href")])
  );
  const chapters = new Set(
    Array.from(epub.getElementsByTagNameNS("*", "itemref"))
      .filter((item) => item.getAttribute("linear") !== "no")
      .map((item) => manifest.get(item.getAttribute("idref")))
  );
  let count = 0;
  for (const href of chapters) {
    if (!href) continue;
    const url = new URL(href, base);
    if (url.origin !== base.origin) continue;
    const chapter = await readXml(decodeURIComponent(url.pathname.slice(1)));
    const body = chapter?.getElementsByTagNameNS("*", "body")[0];
    if (!body) continue;
    for (const element of Array.from(body.getElementsByTagName("*"))) {
      if (["script", "style", "svg"].includes(element.localName)) element.remove();
    }
    count += countCharacters(body.textContent || "");
    if (count >= maxCharacters) break;
  }
  return count;
}

function getCharacterCount(book: Book) {
  const format = book.format.toLowerCase();
  if (!["epub", "txt", "md"].includes(format) || book.size > 32 * 1024 * 1024) {
    return Promise.resolve(0);
  }
  const cacheKey = JSON.stringify([book.key, book.md5, book.size, book.path]);
  let pending = countCache.get(cacheKey);
  if (!pending) {
    pending = countQueue
      .then(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
      .then(() => readCharacterCount(book, format))
      .catch(() => 0);
    countQueue = pending;
    countCache.set(cacheKey, pending);
    void pending.then((count) => {
      if (!count) countCache.delete(cacheKey);
    });
  }
  return pending;
}

function coverColors(image: HTMLImageElement) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 10;
  try {
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(image, 0, 0, image.naturalWidth, image.naturalHeight / 2, 0, 0, 10, 10);
    const pixels = context.getImageData(0, 0, 10, 10).data;
    const buckets = new Map<number, [number, number, number, number]>();
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] < 200) continue;
      const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
      const key = ((r >> 5) << 6) + ((g >> 5) << 3) + (b >> 5);
      const bucket = buckets.get(key) || [0, 0, 0, 0];
      buckets.set(key, [bucket[0] + r, bucket[1] + g, bucket[2] + b, bucket[3] + 1]);
    }
    const dominant = Array.from(buckets.values()).sort((a, b) => b[3] - a[3])[0];
    if (!dominant) return null;
    const rgb = dominant.slice(0, 3).map((channel) => Math.round(channel / dominant[3]));
    const luminance = rgb.reduce((total, channel, i) => {
      const value = channel / 255;
      const linear = value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      return total + linear * [0.2126, 0.7152, 0.0722][i];
    }, 0);
    return { stock: `rgb(${rgb.join(",")})`, ink: luminance > 0.179 ? "#000" : "#fff" };
  } catch {
    return null;
  }
}

export default function BookSpine({
  title, bookKey, book, cover, isOffline, selected, dropTarget, onClick, ...actions
}: Props) {
  const [count, setCount] = useState(0);
  const [palette, setPalette] = useState<{
    source: string;
    colors: ReturnType<typeof coverColors>;
  }>();
  useEffect(() => {
    if (!book || !isOffline) return;
    let cancelled = false;
    void getCharacterCount(book).then((value) => {
      if (!cancelled) setCount(value);
    });
    return () => { cancelled = true; };
  }, [book, isOffline]);

  const width = count
    ? 14 + Math.round(10 * Math.min(1, Math.log1p(count / 80_000) / Math.log1p(maxCharacters / 80_000)))
    : 18;
  const variant = Array.from(bookKey).reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 0);
  const height = heights[variant % heights.length];
  const graphemes = Array.from(segmenter.segment(title), ({ segment }) => segment);
  const fontSize = Math.max(
    8,
    Math.min(11, Math.round(width / 2), Math.floor((height - 22) / Math.max(1, graphemes.length) / 1.05))
  );
  const maxTitleLength = Math.floor((height - 22) / (fontSize * 1.05));
  const displayTitle = graphemes.length > maxTitleLength
    ? graphemes.slice(0, maxTitleLength - 1).join("") + "…"
    : title;
  const colors = palette?.source === cover ? palette?.colors : undefined;
  const style = {
    "--spine-width": `${width}px`,
    "--spine-height": `${height}px`,
    "--spine-font-size": `${fontSize}px`,
    "--spine-stock": colors?.stock,
    "--spine-ink": colors?.ink,
  } as CSSProperties;

  return (
    <div className="shelf-spine-slot" style={style}>
      <button
        type="button"
        draggable
        className={`shelf-spine${dropTarget ? " shelf-spine-drop-target" : ""}`}
        data-binding={variant % 3}
        aria-label={title}
        aria-pressed={selected}
        title={title}
        {...actions}
        onClick={(event) => {
          if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            event.currentTarget.getAnimations().forEach((animation) => animation.cancel());
            event.currentTarget.animate(
              [{ transform: "translateY(0)" }, { transform: "translateY(-6px)", offset: 0.45 }, { transform: "translateY(0)" }],
              { duration: 420, easing: "ease-out" }
            );
          }
          onClick(event);
        }}
      >
        {cover && (
          <span className="shelf-spine-art" aria-hidden="true">
            <img
              key={cover}
              src={cover}
              alt=""
              draggable={false}
              onLoad={(event) => setPalette({ source: cover, colors: coverColors(event.currentTarget) })}
              onError={(event) => { event.currentTarget.hidden = true; }}
            />
          </span>
        )}
        <span className="shelf-spine-title" aria-hidden="true">{displayTitle}</span>
      </button>
    </div>
  );
}
