/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Injectable } from '@nestjs/common';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { JuiceSettingsService } from '@/core/JuiceSettingsService.js';
import { DisposableEmailDomainService } from '@/core/DisposableEmailDomainService.js';
import { resolveSignupApprovalSettings, resolveExploreOtherServersSettings, resolveEmailSettings, resolveEmojiRequestSettings, resolveAvatarDecorationRequestSettings, resolveRankingSettings, resolveRelayTimelineSettings, resolveMediaTimelineSettings, resolveLatexSettings, resolveReactionPiggybackSettings, resolveContactFormSettings, resolveCustomSplashTextSettings, resolveFollowApprovalDefaultSettings, resolveImportApprovalSettings, resolveReportCategorySettings, resolveEmailAliasSettings, resolveDisposableEmailSettings, resolveAiGeneratedFallbackCwSettings, resolveNovelFallbackCwSettings, resolveOauthLoginSettings, resolveMidiPlayerSettings, resolveDrawRoomSettings, resolveRemoteAvatarDecorationSettings, resolveDrawRoomLimitSettings, resolveCustomHeadTagsSettings, resolveChannelFederationSettings, resolveJuiceWrappedSettings } from '@/models/JuiceSettings.js';

export const meta = {
	tags: ['admin'],

	requireCredential: true,
	requireAdmin: true,
	kind: 'read:admin:juice-settings',

	res: {
		type: 'object',
		optional: false, nullable: false,
		properties: {
			approvalRequiredForSignup: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			signupReasonRequired: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			signupReasonMaxLength: {
				type: 'number',
				optional: false, nullable: false,
			},
			invitationRegistrationEnabled: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			exploreOtherServersEnabled: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			defaultEmailLang: {
				type: 'string',
				optional: false, nullable: false,
			},
			emojiRequestEnabled: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			// JUICE: 絵文字申請フォームでカテゴリ・タグ・ライセンスの入力を必須にするか
			emojiRequestRequireCategory: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			emojiRequestRequireTags: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			emojiRequestRequireLicense: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			avatarDecorationRequestEnabled: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			// JUICE: アバターデコレーション申請フォームでカテゴリ・説明の入力を必須にするか
			avatarDecorationRequestRequireCategory: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			avatarDecorationRequestRequireDescription: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			// JUICE: リモートのユーザーのアイコンのデコレーションを表示するか
			remoteAvatarDecorationsEnabled: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			rankingAggregationPeriodHours: {
				type: 'number',
				optional: false, nullable: false,
			},
			rankingDisplayCount: {
				type: 'number',
				optional: false, nullable: false,
			},
			relayTimelineEnabled: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			mediaTimelineEnabled: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			latexEnabled: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			reactionPiggybackOnRemoteEnabled: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			contactFormEnabled: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			contactFormLimit: {
				type: 'number',
				optional: false, nullable: false,
			},
			contactFormRequireAuth: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			contactFormContentMaxLength: {
				type: 'number',
				optional: false, nullable: false,
			},
			contactFormCategories: {
				type: 'array',
				optional: false, nullable: false,
				items: {
					type: 'object',
					optional: false, nullable: false,
					properties: {
						key: { type: 'string', optional: false, nullable: false },
						text: { type: 'string', optional: false, nullable: false },
						enabled: { type: 'boolean', optional: false, nullable: false },
						order: { type: 'number', optional: false, nullable: false },
						isDefault: { type: 'boolean', optional: false, nullable: false },
					},
				},
			},
			customSplashText: {
				type: 'array',
				optional: false, nullable: false,
				items: { type: 'string', optional: false, nullable: false },
			},
			customHeadTags: {
				type: 'string',
				optional: false, nullable: false,
			},
			channelFederationTagPrefix: {
				type: 'string',
				optional: false, nullable: false,
			},
			followApprovalDefaultLocalSeconds: {
				type: 'integer',
				optional: false, nullable: false,
			},
			followApprovalDefaultRemoteSeconds: {
				type: 'integer',
				optional: false, nullable: false,
			},
			importApprovalRequiredTypes: {
				type: 'array',
				optional: false, nullable: false,
				items: { type: 'string', optional: false, nullable: false, enum: ['following', 'muting', 'blocking', 'userLists', 'antennas'] },
			},
			reportCategories: {
				type: 'array',
				optional: false, nullable: false,
				items: {
					type: 'object',
					optional: false, nullable: false,
					properties: {
						key: { type: 'string', optional: false, nullable: false },
						text: { type: 'string', optional: false, nullable: false },
						enabled: { type: 'boolean', optional: false, nullable: false },
						order: { type: 'number', optional: false, nullable: false },
						isDefault: { type: 'boolean', optional: false, nullable: false },
					},
				},
			},
			blockEmailDotAliasRegistration: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			blockEmailPlusAliasRegistration: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			disposableEmailBlocklistEnabled: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			disposableEmailAllowDomains: {
				type: 'array',
				optional: false, nullable: false,
				items: { type: 'string', optional: false, nullable: false },
			},
			// 使い捨てメールアドレスのドメインの一覧の状態(件数と、取ってきた日時。まだ取っていなければ0・null)
			disposableEmailBlocklistCount: {
				type: 'number',
				optional: false, nullable: false,
			},
			disposableEmailBlocklistFetchedAt: {
				type: 'string',
				optional: false, nullable: true,
				format: 'date-time',
			},
			aiGeneratedFallbackCwEnabled: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			novelFallbackCwEnabled: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			discordOauthEnabled: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			discordOauthClientId: {
				type: 'string',
				optional: false, nullable: true,
			},
			discordOauthClientSecret: {
				type: 'string',
				optional: false, nullable: true,
			},
			googleOauthEnabled: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			googleOauthClientId: {
				type: 'string',
				optional: false, nullable: true,
			},
			googleOauthClientSecret: {
				type: 'string',
				optional: false, nullable: true,
			},
			githubOauthEnabled: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			githubOauthClientId: {
				type: 'string',
				optional: false, nullable: true,
			},
			githubOauthClientSecret: {
				type: 'string',
				optional: false, nullable: true,
			},
			gitlabOauthEnabled: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			gitlabOauthClientId: {
				type: 'string',
				optional: false, nullable: true,
			},
			gitlabOauthClientSecret: {
				type: 'string',
				optional: false, nullable: true,
			},
			microsoftOauthEnabled: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			microsoftOauthClientId: {
				type: 'string',
				optional: false, nullable: true,
			},
			microsoftOauthClientSecret: {
				type: 'string',
				optional: false, nullable: true,
			},
			midiPlayerMaxSize: {
				type: 'number',
				optional: false, nullable: false,
			},
			// JUICE: 絵チャの1つの部屋の全員の線のデータ量の合計の上限(MB)
			drawRoomMaxRoomMegabytes: {
				type: 'integer',
				optional: false, nullable: false,
			},
			drawRoomEnabled: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			// JUICE: 「JUICE Wrapped」(1年のふりかえり)を使えるようにするか
			juiceWrappedEnabled: {
				type: 'boolean',
				optional: false, nullable: false,
			},
		},
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {},
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		private juiceSettingsService: JuiceSettingsService,
		private disposableEmailDomainService: DisposableEmailDomainService,
	) {
		super(meta, paramDef, async () => {
			const settings = await this.juiceSettingsService.fetch();
			// 一覧の状態は、使っているときだけ出す(オフの間は、前に取った一覧が残っていても0件・未取得とする)
			const blocklistStatus = resolveDisposableEmailSettings(settings).disposableEmailBlocklistEnabled
				? await this.disposableEmailDomainService.status()
				: { count: 0, fetchedAt: null };
			return {
				...resolveSignupApprovalSettings(settings),
				...resolveExploreOtherServersSettings(settings),
				...resolveEmailSettings(settings),
				...resolveEmojiRequestSettings(settings),
				...resolveAvatarDecorationRequestSettings(settings),
				...resolveRankingSettings(settings),
				...resolveRelayTimelineSettings(settings),
				...resolveMediaTimelineSettings(settings),
				...resolveLatexSettings(settings),
				...resolveReactionPiggybackSettings(settings),
				...resolveContactFormSettings(settings),
				...resolveCustomSplashTextSettings(settings),
				...resolveCustomHeadTagsSettings(settings),
				...resolveChannelFederationSettings(settings),
				...resolveFollowApprovalDefaultSettings(settings),
				...resolveImportApprovalSettings(settings),
				...resolveReportCategorySettings(settings),
				...resolveEmailAliasSettings(settings),
				...resolveDisposableEmailSettings(settings),
				disposableEmailBlocklistCount: blocklistStatus.count,
				disposableEmailBlocklistFetchedAt: blocklistStatus.fetchedAt,
				...resolveAiGeneratedFallbackCwSettings(settings),
				...resolveNovelFallbackCwSettings(settings),
				...resolveOauthLoginSettings(settings),
				...resolveMidiPlayerSettings(settings),
				...resolveDrawRoomSettings(settings),
				...resolveRemoteAvatarDecorationSettings(settings),
				...resolveDrawRoomLimitSettings(settings),
				...resolveJuiceWrappedSettings(settings),
			};
		});
	}
}
