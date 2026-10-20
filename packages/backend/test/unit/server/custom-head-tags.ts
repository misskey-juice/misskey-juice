/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { describe, expect, test } from 'vitest';
import { createElement } from '@kitajs/html';
import { excludeConflictingHeadTags, parseCustomHeadTags } from '@/server/web/custom-head-tags.js';

// JUICE: 管理者がJUICE設定から<head>に足すタグ
describe('parseCustomHeadTags', () => {
	test('metaとlinkを読み取る', () => {
		expect(parseCustomHeadTags(`
			<meta property="og:type" content="website" />
			<meta name="google-site-verification" content="abc">
			<link rel="me" href="https://example.com/@juice">
		`)).toEqual([
			{ tag: 'meta', attrs: { property: 'og:type', content: 'website' } },
			{ tag: 'meta', attrs: { name: 'google-site-verification', content: 'abc' } },
			{ tag: 'link', attrs: { rel: 'me', href: 'https://example.com/@juice' } },
		]);
	});

	test('空なら何も足さない', () => {
		expect(parseCustomHeadTags('')).toEqual([]);
		expect(parseCustomHeadTags('  \n ')).toEqual([]);
	});

	test('大文字で書いたタグ・属性も読み取る(値はそのまま)', () => {
		expect(parseCustomHeadTags('<META NAME="X-Verify" CONTENT="AbC"><LINK REL="me" HREF="https://example.com/@Juice">')).toEqual([
			{ tag: 'meta', attrs: { name: 'X-Verify', content: 'AbC' } },
			{ tag: 'link', attrs: { rel: 'me', href: 'https://example.com/@Juice' } },
		]);
	});

	test('コメントの中・scriptの中に書いたタグは読み取らない', () => {
		expect(parseCustomHeadTags(`
			<!-- <meta name="a" content="1"> -->
			<script><meta name="b" content="2"></script>
			<meta name="c" content="3">
		`)).toEqual([
			{ tag: 'meta', attrs: { name: 'c', content: '3' } },
		]);
	});

	test('読み取れないほど入れ子が深い入力は、エラーにせず何も足さない', () => {
		expect(parseCustomHeadTags('<i>'.repeat(600) + '<meta name="x" content="y">')).toEqual([]);
	});

	test('metaとlink以外のタグ・決まっていない属性は捨てる', () => {
		expect(parseCustomHeadTags(`
			<script>alert(1)</script>
			<style>body { display: none; }</style>
			<base href="https://evil.example/">
			<meta http-equiv="refresh" content="0;url=https://evil.example/">
			<meta name="x" content="y" onload="alert(1)">
		`)).toEqual([
			{ tag: 'meta', attrs: { name: 'x', content: 'y' } },
		]);
	});

	test('http(s)・サイト内のパス以外のURLのlinkは捨てる', () => {
		expect(parseCustomHeadTags(`
			<link rel="me" href="javascript:alert(1)">
			<link rel="me" href="//evil.example/">
			<link rel="me" href="/\\evil.example/">
			<link rel="me">
			<link rel="alternate" href="/feed.xml">
		`)).toEqual([
			{ tag: 'link', attrs: { rel: 'alternate', href: '/feed.xml' } },
		]);
	});

	test('ページの見た目・動きを変えるrelのlinkは捨てる', () => {
		expect(parseCustomHeadTags(`
			<link rel="stylesheet" href="https://evil.example/x.css">
			<link rel="manifest" href="https://evil.example/manifest.json">
			<link rel="icon" href="https://evil.example/favicon.ico">
			<link rel="preload" href="https://evil.example/x.js">
			<link rel="me stylesheet" href="https://evil.example/x.css">
			<link rel="ME author" href="https://example.com/">
		`)).toEqual([
			{ tag: 'link', attrs: { rel: 'ME author', href: 'https://example.com/' } },
		]);
	});

	test('文字参照は書いた通りの値で出す', () => {
		const [tag] = parseCustomHeadTags('<meta name="x" content="a&amp;lt;b &amp; c">');
		expect(createElement('meta', tag.attrs)).toBe('<meta name="x" content="a&amp;lt;b &amp; c"/>');
	});

	test('属性の値は描画のときにエスケープされ、属性の外に出られない', () => {
		const [tag] = parseCustomHeadTags('<meta name="x" content="&quot;><script>alert(1)</script>">');
		expect(createElement('meta', tag.attrs)).toBe('<meta name="x" content="&#34;><script>alert(1)</script>"/>');
	});
});

describe('excludeConflictingHeadTags', () => {
	const tags = parseCustomHeadTags(`
		<meta property="og:type" content="website">
		<meta property="og:title" content="x">
		<meta name="description" content="x">
		<meta name="google-site-verification" content="abc">
		<link rel="me" href="https://example.com/">
	`);

	test('ページが元から出している名前のものは除く', () => {
		expect(excludeConflictingHeadTags(tags, { keys: ['og:title', 'description'], prefixes: [] }).map(t => t.attrs.property ?? t.attrs.name ?? t.attrs.rel))
			.toEqual(['og:type', 'google-site-verification', 'me']);
	});

	test('nameとpropertyの両方を持つものも、どちらかが同じなら除く', () => {
		const both = parseCustomHeadTags('<meta property="x" name="viewport" content="width=1">');
		expect(excludeConflictingHeadTags(both, { keys: ['viewport'], prefixes: [] })).toEqual([]);
	});

	test('個別のページでは、og:で始まるものは全部ページ側に任せる', () => {
		expect(excludeConflictingHeadTags(tags, { keys: [], prefixes: ['og:', 'twitter:'] }).map(t => t.attrs.property ?? t.attrs.name ?? t.attrs.rel))
			.toEqual(['description', 'google-site-verification', 'me']);
	});
});
