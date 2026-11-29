// 本文（リッチエディタの HTML）を、描いてよい形にそろえる純粋な関数。
// 入稿者の画面に出る HTML をそのまま差し込まず、許可したタグと属性だけを残す。
// HTML の解釈は ultrahtml に任せ、ここでは許可の一覧と URL の検査だけを持つ。
import {
  ELEMENT_NODE,
  parse,
  renderSync,
  TEXT_NODE,
  transformSync,
  walkSync,
  type ElementNode,
  type Node,
} from "ultrahtml";
import sanitize from "ultrahtml/transformers/sanitize";

/** リッチエディタが出すタグのうち、描いてよいもの */
const ALLOWED_ELEMENTS = [
  "p", "br", "hr", "h2", "h3", "h4", "ul", "ol", "li", "blockquote", "pre", "code",
  "strong", "b", "em", "i", "s", "u", "a", "img", "figure", "figcaption",
  "table", "thead", "tbody", "tfoot", "tr", "th", "td",
];

/** 属性名ごとに、付けてよいタグ。ここに無い属性（style・on* など）は落ちる */
const ALLOWED_ATTRIBUTES: Record<string, string[]> = {
  href: ["a"],
  src: ["img"],
  alt: ["img"],
  width: ["img"],
  height: ["img"],
  colspan: ["td", "th"],
  rowspan: ["td", "th"],
};

/** 本文の画像を載せてよい配信元。microCMS の画面から入れた画像はここに置かれる */
export const BODY_IMAGE_HOST = "images.microcms-assets.io";

const LINK_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

export interface TocItem {
  /** 見出しに振った ID（本文の中で重ならない連番） */
  id: string;
  /** 見出しの水準。2 か 3 */
  level: 2 | 3;
  text: string;
}

export interface PreparedBody {
  /** 消毒を通した HTML。set:html に渡してよいのはこれだけ */
  html: string;
  toc: TocItem[];
}

/** リンクの URL。http・https・mailto だけを返し、それ以外（javascript: や相対パス）は null */
export function safeLinkUrl(url: string): string | null {
  try {
    const parsed = new URL(url.trim());
    return LINK_PROTOCOLS.has(parsed.protocol) ? parsed.toString() : null;
  } catch {
    return null;
  }
}

/** 画像の URL。microCMS の配信元の https だけを返す */
export function safeImageUrl(url: string): string | null {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "https:" && parsed.hostname === BODY_IMAGE_HOST
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

function textOf(node: Node): string {
  if (node.type === TEXT_NODE) return String(node.value);
  const children = (node as ElementNode).children ?? [];
  return children.map(textOf).join("");
}

/** HTML を消毒し、h2・h3 に ID を振って目次を作る */
export function prepareBody(html: string): PreparedBody {
  const cleaned = transformSync(html, [
    sanitize({ allowElements: ALLOWED_ELEMENTS, allowAttributes: ALLOWED_ATTRIBUTES }),
  ]);

  const doc = parse(cleaned);
  const toc: TocItem[] = [];
  const dropped: ElementNode[] = [];

  walkSync(doc, (node) => {
    if (node.type !== ELEMENT_NODE) return;
    const el = node as ElementNode;
    // ultrahtml の sanitize は許可した属性を通すだけで、ほかの属性（onclick・style など）は
    // 落とさないので、許可の一覧に無い属性はここで全部落とす
    for (const name of Object.keys(el.attributes)) {
      if (!ALLOWED_ATTRIBUTES[name.toLowerCase()]?.includes(el.name)) delete el.attributes[name];
    }
    if (el.name === "a") {
      const safe = el.attributes.href === undefined ? null : safeLinkUrl(el.attributes.href);
      if (safe === null) {
        delete el.attributes.href;
      } else {
        el.attributes.href = safe;
        if (safe.startsWith("http")) el.attributes.rel = "noopener noreferrer";
      }
    } else if (el.name === "img") {
      const safe = el.attributes.src === undefined ? null : safeImageUrl(el.attributes.src);
      if (safe === null) dropped.push(el);
      else el.attributes.src = safe;
    } else if (el.name === "h2" || el.name === "h3") {
      const id = `section-${toc.length + 1}`;
      el.attributes.id = id;
      toc.push({ id, level: el.name === "h2" ? 2 : 3, text: textOf(el).trim() });
    }
  });

  for (const el of dropped) {
    el.parent.children = el.parent.children.filter((child) => child !== el);
  }

  return { html: renderSync(doc), toc };
}
