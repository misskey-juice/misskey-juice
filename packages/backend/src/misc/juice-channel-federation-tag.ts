/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// JUICE: チャンネルの「連合用のハッシュタグ」。チャンネルに設定したら、そのチャンネルの投稿に
// #<前に付ける文字><設定した文字> を付けて公開で連合する(設定していなければ今まで通り連合しない)。
// 前に付ける文字(既定はjuice_channel_)は、管理者がJUICE設定で変えられる(JuiceSettingsのresolveChannelFederationSettings)

// 英数字と_だけにする(どのサーバーでもハッシュタグとして同じように読まれるように)
const CHANNEL_FEDERATION_TAG_RE = /^[A-Za-z0-9_]{1,50}$/;

/**
 * 入力された連合用のタグ(前に付ける文字の後ろ)を、保存する形にする。空ならnull(連合しない)、使えない形ならundefined
 */
export function normalizeChannelFederationTag(input: string | null, prefix: string): string | null | undefined {
	if (input == null) return null;
	const tag = input.trim().replace(/^#/, '');
	if (tag === '') return null;
	// 前に付ける文字まで入力されていたら、後ろだけにする
	const body = prefix !== '' && tag.toLowerCase().startsWith(prefix.toLowerCase()) && tag.length > prefix.length ? tag.slice(prefix.length) : tag;
	return CHANNEL_FEDERATION_TAG_RE.test(body) ? body : undefined;
}

/**
 * 投稿に付けるハッシュタグ(#は付けない)
 */
export function channelFederationHashtag(prefix: string, tag: string): string {
	return `${prefix}${tag}`;
}
