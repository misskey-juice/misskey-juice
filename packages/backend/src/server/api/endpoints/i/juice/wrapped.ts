/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import ms from 'ms';
import { Inject, Injectable } from '@nestjs/common';
import { In } from 'typeorm';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { ApiError } from '@/server/api/error.js';
import type { ChannelsRepository, MiUser, NotesRepository } from '@/models/_.js';
import { DI } from '@/di-symbols.js';
import { CustomEmojiService } from '@/core/CustomEmojiService.js';
import { JuiceWrappedService } from '@/core/JuiceWrappedService.js';
import { NoteEntityService } from '@/core/entities/NoteEntityService.js';
import { UserEntityService } from '@/core/entities/UserEntityService.js';
import {
	JUICE_WRAPPED_FIRST_YEAR,
	JuiceWrappedCalendar,
	latestJuiceWrappedYear,
	normalizeTimeZone,
	rankJuiceWrappedPartners,
	scoreJuiceWrappedCompanion,
} from '@/misc/juice-wrapped.js';

const COMPANIONS = 5;
const REACTION_USERS = 3;
const TOP_NOTES = 3;
const CHANNELS = 3;

const countSchema = {
	type: 'object',
	optional: false, nullable: false,
	properties: {
		name: {
			type: 'string',
			optional: false, nullable: false,
		},
		count: {
			type: 'integer',
			optional: false, nullable: false,
		},
	},
} as const;

const numbersSchema = {
	type: 'array',
	optional: false, nullable: false,
	items: {
		type: 'integer',
		optional: false, nullable: false,
	},
} as const;

const reactionsSchema = {
	type: 'object',
	optional: false, nullable: false,
	properties: {
		total: {
			type: 'integer',
			optional: false, nullable: false,
		},
		top: {
			type: 'array',
			optional: false, nullable: false,
			items: countSchema,
		},
		users: {
			type: 'array',
			optional: false, nullable: false,
			items: {
				type: 'object',
				optional: false, nullable: false,
				properties: {
					user: {
						type: 'object',
						optional: false, nullable: false,
						ref: 'UserLite',
					},
					count: {
						type: 'integer',
						optional: false, nullable: false,
					},
				},
			},
		},
	},
} as const;

// JUICE: 「JUICE Wrapped」(1年のふりかえり)。本人の分だけを返す
export const meta = {
	tags: ['account'],

	requireCredential: true,
	secure: true,

	limit: {
		duration: ms('1hour'),
		max: 60,
	},

	errors: {
		functionDisabled: {
			message: 'JUICE Wrapped is currently disabled.',
			code: 'FUNCTION_DISABLED',
			id: 'aebcdbfc-bbe8-463d-a2d3-f67e4321daa5',
		},
		yearNotAvailable: {
			message: 'JUICE Wrapped is not available for the year.',
			code: 'YEAR_NOT_AVAILABLE',
			id: '1986bb99-a378-4c5f-b59d-78c350bba480',
		},
		invalidTimeZone: {
			message: 'The time zone is invalid.',
			code: 'INVALID_TIME_ZONE',
			id: 'f0508033-4007-480f-8f60-b4352a5b23e2',
		},
	},

	res: {
		type: 'object',
		optional: false, nullable: false,
		properties: {
			year: {
				type: 'integer',
				optional: false, nullable: false,
			},
			// falseなら、まだ途中(その年が終わっていない)
			isYearOver: {
				type: 'boolean',
				optional: false, nullable: false,
			},
			aggregatedAt: {
				type: 'string',
				optional: false, nullable: false,
				format: 'date-time',
			},
			notes: {
				type: 'object',
				optional: false, nullable: false,
				properties: {
					// originals・replies・quotes・renotesの合計
					total: {
						type: 'integer',
						optional: false, nullable: false,
					},
					originals: {
						type: 'integer',
						optional: false, nullable: false,
					},
					replies: {
						type: 'integer',
						optional: false, nullable: false,
					},
					quotes: {
						type: 'integer',
						optional: false, nullable: false,
					},
					renotes: {
						type: 'integer',
						optional: false, nullable: false,
					},
					characters: {
						type: 'integer',
						optional: false, nullable: false,
					},
					// ファイルを付けたノート(以下、上の種類とは別に数える)
					withFiles: {
						type: 'integer',
						optional: false, nullable: false,
					},
					polls: {
						type: 'integer',
						optional: false, nullable: false,
					},
					novels: {
						type: 'integer',
						optional: false, nullable: false,
					},
				},
			},
			// 投稿の数。1月1日から(日数分)、0時から(24個)、日曜日から(7個)
			days: numbersSchema,
			hours: numbersSchema,
			weekdays: numbersSchema,
			reactionsReceived: reactionsSchema,
			reactionsGiven: reactionsSchema,
			repliesReceived: {
				type: 'integer',
				optional: false, nullable: false,
			},
			renotesReceived: {
				type: 'integer',
				optional: false, nullable: false,
			},
			topNotes: {
				type: 'array',
				optional: false, nullable: false,
				items: {
					type: 'object',
					optional: false, nullable: false,
					ref: 'Note',
				},
			},
			companions: {
				type: 'array',
				optional: false, nullable: false,
				items: {
					type: 'object',
					optional: false, nullable: false,
					properties: {
						user: {
							type: 'object',
							optional: false, nullable: false,
							ref: 'UserLite',
						},
						replies: {
							type: 'integer',
							optional: false, nullable: false,
						},
						reactions: {
							type: 'integer',
							optional: false, nullable: false,
						},
					},
				},
			},
			hashtags: {
				type: 'array',
				optional: false, nullable: false,
				items: countSchema,
			},
			// 本文で使ったカスタム絵文字
			emojis: {
				type: 'array',
				optional: false, nullable: false,
				items: countSchema,
			},
			channels: {
				type: 'array',
				optional: false, nullable: false,
				items: {
					type: 'object',
					optional: false, nullable: false,
					properties: {
						id: {
							type: 'string',
							optional: false, nullable: false,
							format: 'id',
						},
						name: {
							type: 'string',
							optional: false, nullable: false,
						},
						count: {
							type: 'integer',
							optional: false, nullable: false,
						},
					},
				},
			},
			newFollowers: {
				type: 'integer',
				optional: false, nullable: false,
			},
			loginDays: {
				type: 'integer',
				optional: false, nullable: false,
			},
			// ほかのサーバーのカスタム絵文字のURL(NoteのreactionEmojisと同じ形)
			reactionEmojis: {
				type: 'object',
				optional: false, nullable: false,
				additionalProperties: {
					anyOf: [{
						type: 'string',
					}],
				},
			},
		},
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		// 省略すると、いま見られるいちばん新しい年
		year: { type: 'integer' },
		timeZone: { type: 'string', minLength: 1, maxLength: 64, default: 'UTC' },
	},
	required: [],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		@Inject(DI.notesRepository)
		private notesRepository: NotesRepository,

		@Inject(DI.channelsRepository)
		private channelsRepository: ChannelsRepository,

		private juiceWrappedService: JuiceWrappedService,
		private customEmojiService: CustomEmojiService,
		private noteEntityService: NoteEntityService,
		private userEntityService: UserEntityService,
	) {
		super(meta, paramDef, async (ps, me) => {
			if (!await this.juiceWrappedService.isEnabled()) throw new ApiError(meta.errors.functionDisabled);

			const timeZone = normalizeTimeZone(ps.timeZone);
			if (timeZone == null) throw new ApiError(meta.errors.invalidTimeZone);

			const latestYear = latestJuiceWrappedYear(Date.now(), timeZone);
			const year = ps.year ?? latestYear;
			if (year < JUICE_WRAPPED_FIRST_YEAR || year > latestYear) throw new ApiError(meta.errors.yearNotAvailable);

			const result = await this.juiceWrappedService.fetch(me.id, year, timeZone);

			const { partners, users } = await this.juiceWrappedService.filterPartners(result.partners, me.id);
			const companions = rankJuiceWrappedPartners(partners, scoreJuiceWrappedCompanion, COMPANIONS);
			const reactionSenders = rankJuiceWrappedPartners(partners, partner => partner.reactionsFrom, REACTION_USERS);
			const reactionReceivers = rankJuiceWrappedPartners(partners, partner => partner.reactionsTo, REACTION_USERS);

			const shownUserIds = new Set([...companions, ...reactionSenders, ...reactionReceivers].map(partner => partner.userId));
			const [packedUsers, topNotes, channels, reactionEmojis] = await Promise.all([
				this.userEntityService.packMany([...shownUserIds].map(id => users.get(id)!), me),
				this.packTopNotes(result.topNoteIds, me),
				this.packChannels(result.channels.slice(0, CHANNELS)),
				this.packReactionEmojis([...result.reactionsReceived.top, ...result.reactionsGiven.top].map(x => x.name)),
			]);
			const packedUserOf = (userId: MiUser['id']) => packedUsers.find(user => user.id === userId)!;

			return {
				year,
				isYearOver: result.aggregatedAt >= new JuiceWrappedCalendar(year, timeZone).end,
				aggregatedAt: new Date(result.aggregatedAt).toISOString(),
				notes: result.notes,
				days: result.days,
				hours: result.hours,
				weekdays: result.weekdays,
				reactionsReceived: {
					...result.reactionsReceived,
					users: reactionSenders.map(partner => ({ user: packedUserOf(partner.userId), count: partner.reactionsFrom })),
				},
				reactionsGiven: {
					...result.reactionsGiven,
					users: reactionReceivers.map(partner => ({ user: packedUserOf(partner.userId), count: partner.reactionsTo })),
				},
				repliesReceived: result.repliesReceived,
				renotesReceived: result.renotesReceived,
				topNotes,
				companions: companions.map(partner => ({
					user: packedUserOf(partner.userId),
					replies: partner.repliesTo + partner.repliesFrom,
					reactions: partner.reactionsTo + partner.reactionsFrom,
				})),
				hashtags: result.hashtags,
				emojis: result.emojis,
				channels,
				newFollowers: result.newFollowers,
				loginDays: result.loginDays,
				reactionEmojis,
			};
		});
	}

	private async packTopNotes(noteIds: string[], me: MiUser) {
		if (noteIds.length === 0) return [];

		// 集計したあとに消したノートは出てこない
		const notes = await this.notesRepository.createQueryBuilder('note')
			.where('note.id IN (:...noteIds)', { noteIds })
			.andWhere('note.userId = :userId', { userId: me.id })
			.innerJoinAndSelect('note.user', 'user')
			.leftJoinAndSelect('note.reply', 'reply')
			.leftJoinAndSelect('note.renote', 'renote')
			.leftJoinAndSelect('reply.user', 'replyUser')
			.leftJoinAndSelect('renote.user', 'renoteUser')
			.leftJoinAndSelect('note.channel', 'channel')
			.getMany();
		notes.sort((a, b) => noteIds.indexOf(a.id) - noteIds.indexOf(b.id));

		return await this.noteEntityService.packMany(notes.slice(0, TOP_NOTES), me);
	}

	private async packChannels(counts: { name: string; count: number; }[]) {
		if (counts.length === 0) return [];

		const channels = await this.channelsRepository.findBy({ id: In(counts.map(x => x.name)) });
		return counts.flatMap(({ name: id, count }) => {
			const channel = channels.find(x => x.id === id);
			return channel != null ? [{ id, name: channel.name, count }] : [];
		});
	}

	private async packReactionEmojis(reactions: string[]) {
		// NoteEntityServiceと同じように、ほかのサーバーのカスタム絵文字(:name@host:)のURLだけを入れる
		const names = [...new Set(reactions)]
			.filter(reaction => reaction.startsWith(':') && reaction.includes('@') && !reaction.includes('@.'))
			.map(reaction => reaction.replaceAll(':', ''));
		return await this.customEmojiService.populateEmojis(names, null);
	}
}
