/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { findAll } from 'domutils';
import { parseUntrustedHtml } from '@/misc/parse-untrusted-html.js';
import type { Element } from 'domhandler';

// JUICE: 管理者がJUICE設定から<head>に足すタグ。サイトの所有確認・OGP・rel="me"などに使う<meta>と<link>だけを通し、
// 属性も決まったものだけ残す(scriptなどは入れさせない)。HTMLをそのまま埋め込まず、組み立て直して出す
export type CustomHeadTag = {
	tag: 'meta' | 'link';
	attrs: Record<string, string>;
};

const ALLOWED_ATTRS = {
	meta: ['name', 'property', 'content', 'itemprop', 'media'],
	link: ['rel', 'href', 'type', 'sizes', 'hreflang', 'title', 'media'],
} as const;

// JUICE: linkは、ページの見た目・動き(stylesheet・manifest・icon・preload等)を変えないrelだけ通す
const ALLOWED_LINK_RELS = ['me', 'alternate', 'canonical', 'author', 'license', 'pgpkey', 'privacy-policy', 'terms-of-service', 'help'];

// JUICE: 「//host」「/\host」(ブラウザは別のサイトとして扱う)は、サイト内のパスとみなさない
function isSafeHref(href: string): boolean {
	return /^https?:\/\//i.test(href) || /^\/(?![/\\])/.test(href);
}

// JUICE: 読み取った属性の値は文字参照(&amp;等)が元の文字に戻っているが、描画(kitajs)は属性の"しかエスケープしないため、
// &をここで戻しておく(管理者が書いた通りの値になるように)
function escapeAmpersand(value: string): string {
	return value.replace(/&/g, '&amp;');
}

// JUICE: 読み取りは本家の parseUntrustedHtml (htmlparser2。タグ名・属性名は小文字になる)に任せる。
// 入れ子が深すぎる等で読み取れない入力は、ページを出せなくするのではなく、何も足さないことにする
function findHeadTagElements(input: string): Element[] {
	try {
		return findAll(el => el.name === 'meta' || el.name === 'link', parseUntrustedHtml(input));
	} catch {
		return [];
	}
}

export function parseCustomHeadTags(input: string): CustomHeadTag[] {
	if (input.trim() === '') return [];
	const tags: CustomHeadTag[] = [];
	for (const el of findHeadTagElements(input)) {
		const tag = el.name as CustomHeadTag['tag'];
		const attrs: Record<string, string> = {};
		for (const name of ALLOWED_ATTRS[tag]) {
			const value: string | undefined = el.attribs[name];
			if (value != null) attrs[name] = value;
		}
		if (tag === 'meta' && (attrs.name ?? attrs.property ?? attrs.itemprop) == null) continue;
		if (tag === 'link') {
			const rels = (attrs.rel ?? '').toLowerCase().split(/\s+/).filter(rel => rel !== '');
			if (rels.length === 0 || !rels.every(rel => ALLOWED_LINK_RELS.includes(rel))) continue;
			if (attrs.href == null || !isSafeHref(attrs.href)) continue;
		}
		tags.push({ tag, attrs: Object.fromEntries(Object.entries(attrs).map(([name, value]) => [name, escapeAmpersand(value)])) });
	}
	return tags;
}

// JUICE: ページが元から出しているmetaと同じ名前のものは足さない(ページ側を優先する。ノートのページのog:typeなど)
export function excludeConflictingHeadTags(tags: CustomHeadTag[], reserved: { keys: string[]; prefixes: string[] }): CustomHeadTag[] {
	return tags.filter(({ tag, attrs }) => {
		if (tag !== 'meta') return true;
		// property・name・itempropのどれか1つでもページ側と同じなら除く
		const keys = [attrs.property, attrs.name, attrs.itemprop].filter(key => key != null).map(key => key.toLowerCase());
		return !keys.some(key => reserved.keys.includes(key) || reserved.prefixes.some(prefix => key.startsWith(prefix)));
	});
}
