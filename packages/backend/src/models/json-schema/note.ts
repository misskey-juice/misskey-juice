/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

export const packedNoteSchema = {
	type: 'object',
	properties: {
		id: {
			type: 'string',
			optional: false, nullable: false,
			format: 'id',
			example: 'xxxxxxxxxx',
		},
		createdAt: {
			type: 'string',
			optional: false, nullable: false,
			format: 'date-time',
		},
		deletedAt: {
			type: 'string',
			optional: true, nullable: true,
			format: 'date-time',
		},
		text: {
			type: 'string',
			optional: false, nullable: true,
		},
		cw: {
			type: 'string',
			optional: true, nullable: true,
		},
		// JUICE: このノートの言語(BCP 47言語タグ)。未指定の場合はnull
		lang: {
			type: 'string',
			optional: true, nullable: true,
		},
		userId: {
			type: 'string',
			optional: false, nullable: false,
			format: 'id',
		},
		user: {
			type: 'object',
			ref: 'UserLite',
			optional: false, nullable: false,
		},
		replyId: {
			type: 'string',
			optional: true, nullable: true,
			format: 'id',
			example: 'xxxxxxxxxx',
		},
		renoteId: {
			type: 'string',
			optional: true, nullable: true,
			format: 'id',
			example: 'xxxxxxxxxx',
		},
		reply: {
			type: 'object',
			optional: true, nullable: true,
			ref: 'Note',
		},
		renote: {
			type: 'object',
			optional: true, nullable: true,
			ref: 'Note',
		},
		isHidden: {
			type: 'boolean',
			optional: true, nullable: false,
		},
		visibility: {
			type: 'string',
			optional: false, nullable: false,
			enum: ['public', 'home', 'followers', 'specified'],
		},
		mentions: {
			type: 'array',
			optional: true, nullable: false,
			items: {
				type: 'string',
				optional: false, nullable: false,
				format: 'id',
			},
		},
		visibleUserIds: {
			type: 'array',
			optional: true, nullable: false,
			items: {
				type: 'string',
				optional: false, nullable: false,
				format: 'id',
			},
		},
		// JUICE: 「相互のみ」で投稿した指名のノートのときだけtrue(それ以外は付けない)
		isMutualOnly: {
			type: 'boolean',
			optional: true, nullable: false,
		},
		fileIds: {
			type: 'array',
			optional: true, nullable: false,
			items: {
				type: 'string',
				optional: false, nullable: false,
				format: 'id',
			},
		},
		files: {
			type: 'array',
			optional: true, nullable: false,
			items: {
				type: 'object',
				optional: false, nullable: false,
				ref: 'DriveFile',
			},
		},
		tags: {
			type: 'array',
			optional: true, nullable: false,
			items: {
				type: 'string',
				optional: false, nullable: false,
			},
		},
		poll: {
			type: 'object',
			optional: true, nullable: true,
			properties: {
				expiresAt: {
					type: 'string',
					optional: true, nullable: true,
					format: 'date-time',
				},
				multiple: {
					type: 'boolean',
					optional: false, nullable: false,
				},
				choices: {
					type: 'array',
					optional: false, nullable: false,
					items: {
						type: 'object',
						optional: false, nullable: false,
						properties: {
							isVoted: {
								type: 'boolean',
								optional: false, nullable: false,
							},
							text: {
								type: 'string',
								optional: false, nullable: false,
							},
							votes: {
								type: 'number',
								optional: false, nullable: false,
							},
						},
					},
				},
			},
		},
		emojis: {
			type: 'object',
			optional: true, nullable: false,
			additionalProperties: {
				anyOf: [{
					type: 'string',
				}],
			},
		},
		channelId: {
			type: 'string',
			optional: true, nullable: true,
			format: 'id',
			example: 'xxxxxxxxxx',
		},
		channel: {
			type: 'object',
			optional: true, nullable: true,
			properties: {
				id: {
					type: 'string',
					optional: false, nullable: false,
				},
				name: {
					type: 'string',
					optional: false, nullable: false,
				},
				color: {
					type: 'string',
					optional: false, nullable: false,
				},
				isSensitive: {
					type: 'boolean',
					optional: false, nullable: false,
				},
				allowRenoteToExternal: {
					type: 'boolean',
					optional: false, nullable: false,
				},
				// JUICE: 連合用のハッシュタグ(#juice_channel_の後ろ)。nullなら連合しない
				federationTag: {
					type: 'string',
					optional: false, nullable: true,
				},
				userId: {
					type: 'string',
					optional: false, nullable: true,
				},
			},
		},
		localOnly: {
			type: 'boolean',
			optional: true, nullable: false,
		},
		isAIGenerated: {
			type: 'boolean',
			optional: false, nullable: false,
		},
		// JUICE: trueの場合、withFiles指定のタイムライン(メディアタイムライン)から除外される
		hideFromMediaTimeline: {
			type: 'boolean',
			optional: false, nullable: false,
		},
		// JUICE: 「小説」フラグ。onlyNovel指定のタイムラインの絞り込み対象になる
		isNovel: {
			type: 'boolean',
			optional: false, nullable: false,
		},
		// JUICE: 投稿者がダウンロードさせないことにした小説のtxtがあり、その添付を除いてある(本文は notes/novel-text で読む)
		novelTextProtected: {
			type: 'boolean',
			optional: true, nullable: false,
		},
		// JUICE: リモートで編集された投稿の、最後に編集された日時(編集されていなければ無い)
		updatedAt: {
			type: 'string',
			optional: true, nullable: false,
			format: 'date-time',
		},
		relayId: {
			type: 'string',
			optional: true, nullable: true,
			format: 'id',
			example: 'xxxxxxxxxx',
		},
		reactionAcceptance: {
			type: 'string',
			optional: false, nullable: true,
			enum: ['likeOnly', 'likeOnlyForRemote', 'nonSensitiveOnly', 'nonSensitiveOnlyForLocalLikeOnlyForRemote', null],
		},
		reactionEmojis: {
			type: 'object',
			optional: false, nullable: false,
			additionalProperties: {
				anyOf: [{
					type: 'string',
				}],
			},
		},
		reactions: {
			type: 'object',
			optional: false, nullable: false,
			additionalProperties: {
				anyOf: [{
					type: 'number',
				}],
			},
		},
		reactionCount: {
			type: 'number',
			optional: false, nullable: false,
		},
		renoteCount: {
			type: 'number',
			optional: false, nullable: false,
		},
		repliesCount: {
			type: 'number',
			optional: false, nullable: false,
		},
		uri: {
			type: 'string',
			optional: true, nullable: false,
		},
		url: {
			type: 'string',
			optional: true, nullable: false,
		},
		reactionAndUserPairCache: {
			type: 'array',
			optional: true, nullable: false,
			items: {
				type: 'string',
				optional: false, nullable: false,
			},
		},
		clippedCount: {
			type: 'number',
			optional: true, nullable: false,
		},
		hasPoll: {
			type: 'boolean',
			optional: true, nullable: false,
		},

		myReaction: {
			type: 'string',
			optional: true, nullable: true,
		},
	},
} as const;
