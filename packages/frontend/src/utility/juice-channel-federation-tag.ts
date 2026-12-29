/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { ref } from 'vue';
import type { Ref } from 'vue';
import { juicePublicSettingsCache } from '@/cache.js';

// JUICE: チャンネルの「連合用のハッシュタグ」(backendのmisc/juice-channel-federation-tag.tsと同じ決まり)。
// 前に付ける文字は管理者がJUICE設定で変えられる(既定はjuice_channel_)

export const DEFAULT_CHANNEL_FEDERATION_TAG_PREFIX = 'juice_channel_';

// 英数字と_だけ(どのサーバーでもハッシュタグとして同じように読まれるように)
const CHANNEL_FEDERATION_TAG_RE = /^[A-Za-z0-9_]{1,50}$/;
const CHANNEL_FEDERATION_TAG_PREFIX_RE = /^[A-Za-z0-9_]{0,50}$/;

/**
 * 入力欄の値が使える形か(空は「連合しない」なので使える)
 */
export function isValidChannelFederationTagInput(input: string, prefix: string): boolean {
	const tag = input.trim().replace(/^#/, '');
	if (tag === '') return true;
	const body = prefix !== '' && tag.toLowerCase().startsWith(prefix.toLowerCase()) && tag.length > prefix.length ? tag.slice(prefix.length) : tag;
	return CHANNEL_FEDERATION_TAG_RE.test(body);
}

/**
 * 管理者が決める「前に付ける文字」として使える形か(空でもよい)
 */
export function isValidChannelFederationTagPrefix(prefix: string): boolean {
	return CHANNEL_FEDERATION_TAG_PREFIX_RE.test(prefix);
}

/**
 * 投稿に付くハッシュタグ(#付き)
 */
export function channelFederationHashtag(prefix: string, tag: string): string {
	return `#${prefix}${tag}`;
}

/**
 * サーバーの「前に付ける文字」。読み込むまでは既定の値
 */
export function useChannelFederationTagPrefix(): Ref<string> {
	const prefix = ref(DEFAULT_CHANNEL_FEDERATION_TAG_PREFIX);
	juicePublicSettingsCache.fetch().then(settings => {
		prefix.value = settings.channelFederationTagPrefix;
	}).catch(() => { /* 既定の値のまま */ });
	return prefix;
}
