/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { markRaw } from 'vue';
import * as Misskey from 'misskey-js';
import { prefersReducedMotion } from '@@/js/config.js';
import { hemisphere } from '@@/js/intl-const.js';
import type { DeviceKind } from '@/utility/device-kind.js';
import type { TIPS } from '@/tips.js';
import { Pizzax } from '@/lib/pizzax.js';
import { DEFAULT_DEVICE_KIND } from '@/utility/device-kind.js';

/**
 * 「状態」を管理するストア(not「設定」)
 */
export const store = markRaw(new Pizzax('base', {
	accountSetupWizard: {
		where: 'account',
		default: 0,
	},
	tips: {
		where: 'device',
		default: {} as Partial<Record<typeof TIPS[number], boolean>>, // true = 既読
	},
	memo: {
		where: 'account',
		default: null as string | null,
	},
	reactionAcceptance: {
		where: 'account',
		default: 'nonSensitiveOnly' as 'likeOnly' | 'likeOnlyForRemote' | 'nonSensitiveOnly' | 'nonSensitiveOnlyForLocalLikeOnlyForRemote' | null,
	},
	mutedAds: {
		where: 'account',
		default: [] as string[],
	},
	// JUICE: タイムラインの上の「JUICE Wrapped」のお知らせを閉じた年(何年の分を閉じたか)
	juiceWrappedBannerClosedYear: {
		where: 'account',
		default: 0,
	},
	visibility: {
		where: 'deviceAccount',
		default: 'public' as (typeof Misskey.noteVisibilities)[number],
	},
	localOnly: {
		where: 'deviceAccount',
		default: false,
	},
	// JUICE: 公開範囲を覚えておく設定のとき、「相互のみ」を選んでいたか(visibilityはspecified)
	isMutualOnly: {
		where: 'deviceAccount',
		default: false,
	},
	showPreview: {
		where: 'device',
		default: false,
	},
	tl: {
		where: 'deviceAccount',
		default: {
			src: 'home' as 'home' | 'local' | 'social' | 'global' | 'relay' | 'media' | `list:${string}`,
			userList: null as Misskey.entities.UserList | null,
			filter: {
				withReplies: true,
				withRenotes: true,
				withSensitive: true,
				onlyFiles: false,
				// JUICE: ホームタイムラインをローカルユーザーの投稿だけに絞り込む
				localOnly: false,
				// JUICE: 「小説」フラグが付いた投稿だけに絞り込む
				onlyNovel: false,
				// JUICE: ホーム・ソーシャルタイムラインに、ホーム・鍵・DMの投稿を出さない
				onlyPublic: false,
			},
		},
	},
	darkMode: {
		where: 'device',
		default: false,
	},
	// JUICE: 小説ビューワーの表示の設定は、プロファイル(prefer)へ移した。以下の8つは、前の値を1回だけ
	// 取り込むために残している(utility/juice-boot-preferences.tsのmigrateJuiceLocalPreferences)。新しく使わないこと
	// JUICE: 小説ビューワーの書字方向
	novelViewerWritingMode: {
		where: 'device',
		default: 'vertical' as 'vertical' | 'horizontal',
	},
	// JUICE: 小説ビューワーの文字サイズ(em単位の倍率)
	novelViewerFontSize: {
		where: 'device',
		default: 1.1,
	},
	// JUICE: 小説ビューワーの背景テーマ
	novelViewerTheme: {
		where: 'device',
		default: 'auto' as 'auto' | 'light' | 'sepia' | 'dark' | 'custom',
	},
	// JUICE: 小説ビューワーの段落字下げ(行頭に全角スペースが無ければ自動で補う)
	novelViewerParagraphIndent: {
		where: 'device',
		default: true,
	},
	// JUICE: 小説ビューワーの青空文庫記法変換(｜漢字《かんじ》のルビ、［＃ここからN字下げ］等)
	novelViewerAozoraNotation: {
		where: 'device',
		default: true,
	},
	// JUICE: 小説ビューワーの書体
	novelViewerFontFamily: {
		where: 'device',
		default: 'default' as 'default' | 'mincho' | 'gothic',
	},
	// JUICE: 小説ビューワーのカスタムテーマ(novelViewerTheme: 'custom' のときに使う文字色・背景色)
	novelViewerCustomTextColor: {
		where: 'device',
		default: '#1a1a1a',
	},
	novelViewerCustomBgColor: {
		where: 'device',
		default: '#ffffff',
	},
	// JUICE: 小説ビューワーの続きから読める位置(しおり。ノートIDごと)。
	// 縦書きは本文全体のうちの位置(ratio。古いものはページ番号のpageだけ)、横書きは[newpage]のページ(section)と
	// その中の位置(sectionRatio)。際限無く増えないよう、直近50件を上限にMkEmojiPicker.vueのrecentlyUsedEmojisと同じ方式で切り詰める
	novelViewerProgress: {
		where: 'device',
		default: {} as Record<string, { page?: number; ratio?: number; section?: number; sectionRatio?: number; updatedAt: number }>,
	},
	// JUICE: 小説ビューワーの、行に挟むしおり(ノートIDごと。章・行・行の書き出し)。直近50作品までに切り詰める
	novelViewerBookmarks: {
		where: 'device',
		default: {} as Record<string, { items: import('@/utility/novel-bookmark.js').NovelBookmark[]; updatedAt: number }>,
	},
	realtimeMode: {
		where: 'device',
		default: true,
	},
	recentlyUsedEmojis: {
		where: 'device',
		default: [] as string[],
	},
	recentlyUsedUsers: {
		where: 'device',
		default: [] as string[],
	},
	menuDisplay: {
		where: 'device',
		default: 'sideFull' as 'sideFull' | 'sideIcon'/* | 'top' */,
	},
	postFormWithHashtags: {
		where: 'device',
		default: false,
	},
	postFormHashtags: {
		where: 'device',
		default: '',
	},
	additionalUnicodeEmojiIndexes: {
		where: 'device',
		default: {} as Record<string, Record<string, string[]>>,
	},
	pluginTokens: {
		where: 'deviceAccount',
		default: {} as Record<string, string>, // plugin id, token
	},
	accountTokens: {
		where: 'device',
		default: {} as Record<string, string>, // host/userId, token
	},
	accountInfos: {
		where: 'device',
		default: {} as Record<string, Misskey.entities.MeDetailed>, // host/userId, user
	},

	enablePreferencesAutoCloudBackup: {
		where: 'device',
		default: false,
	},
	showPreferencesAutoCloudBackupSuggestion: {
		where: 'device',
		default: true,
	},
	showStoragePersistenceSuggestion: {
		where: 'device',
		default: true,
	},
}));

// TODO: 他のタブと永続化されたstateを同期

const PREFIX = 'miux:' as const;

interface Watcher {
	key: string;
	callback: (value: unknown) => void;
}
