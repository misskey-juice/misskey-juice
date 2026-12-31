/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import * as Redis from 'ioredis';
import { In } from 'typeorm';
import { DI } from '@/di-symbols.js';
import { bindThis } from '@/decorators.js';
import type {
	ChannelsRepository,
	FollowingsRepository,
	MiMeta,
	MiNote,
	MiNoteReaction,
	MiUser,
	NoteReactionsRepository,
	NotesRepository,
	UserProfilesRepository,
	UsersRepository,
} from '@/models/_.js';
import { IdService } from '@/core/IdService.js';
import { ReactionService } from '@/core/ReactionService.js';
import { ReactionsBufferingService } from '@/core/ReactionsBufferingService.js';
import { CacheService } from '@/core/CacheService.js';
import { JuiceSettingsService } from '@/core/JuiceSettingsService.js';
import { resolveChannelFederationSettings, resolveJuiceWrappedSettings } from '@/models/JuiceSettings.js';
import { channelFederationHashtag } from '@/misc/juice-channel-federation-tag.js';
import { normalizeTag } from '@/misc/normalize-tag.js';
import {
	JuiceWrappedAggregator,
	JuiceWrappedCalendar,
	withoutChannelFederationTag,
	type JuiceWrappedAggregate,
	type JuiceWrappedPartner,
} from '@/misc/juice-wrapped.js';

/** 1回のクエリで読む数。DBのクエリの時間の上限(10秒)を超えないように、分けて読む */
const ROWS_PER_QUERY = 2000;
const IDS_PER_QUERY = 500;

// 集計の形を変えたら、数字を上げる(古い形のキャッシュを読まないように)
const CACHE_PREFIX = 'juiceWrapped:1';

type NoteRow = {
	id: MiNote['id'];
	textLength: number | null;
	hasCw: boolean;
	replyId: MiNote['replyId'];
	replyUserId: MiNote['replyUserId'];
	renoteId: MiNote['renoteId'];
	renoteUserId: MiNote['renoteUserId'];
	fileCount: number;
	hasPoll: boolean;
	isNovel: boolean;
	visibility: MiNote['visibility'];
	isMutualOnly: boolean;
	channelId: MiNote['channelId'];
	tags: string[];
	emojis: string[];
	reactions: MiNote['reactions'];
	reactionAndUserPairCache: string[];
	renoteCount: number;
	repliesCount: number;
};

type GivenReactionRow = Pick<MiNoteReaction, 'id' | 'noteId' | 'reaction'>;

type UserCountRow = { userId: MiUser['id']; count: number; };

function* chunks<T>(items: T[], size: number): Generator<T[]> {
	for (let i = 0; i < items.length; i += size) {
		yield items.slice(i, i + size);
	}
}

/**
 * JUICE: 「JUICE Wrapped」(1年のふりかえり)の集計。
 * 本人が見るときに、本人のノートとリアクションから数える(前もって全員分を集計したりはしない)
 */
@Injectable()
export class JuiceWrappedService {
	/** いま集計している人 */
	private readonly running = new Map<MiUser['id'], Promise<JuiceWrappedAggregate>>();

	constructor(
		@Inject(DI.meta)
		private meta: MiMeta,

		@Inject(DI.redis)
		private redisClient: Redis.Redis,

		@Inject(DI.usersRepository)
		private usersRepository: UsersRepository,

		@Inject(DI.userProfilesRepository)
		private userProfilesRepository: UserProfilesRepository,

		@Inject(DI.notesRepository)
		private notesRepository: NotesRepository,

		@Inject(DI.noteReactionsRepository)
		private noteReactionsRepository: NoteReactionsRepository,

		@Inject(DI.followingsRepository)
		private followingsRepository: FollowingsRepository,

		@Inject(DI.channelsRepository)
		private channelsRepository: ChannelsRepository,

		private idService: IdService,
		private reactionService: ReactionService,
		private reactionsBufferingService: ReactionsBufferingService,
		private cacheService: CacheService,
		private juiceSettingsService: JuiceSettingsService,
	) {
	}

	@bindThis
	public async isEnabled(): Promise<boolean> {
		return resolveJuiceWrappedSettings(await this.juiceSettingsService.fetch()).juiceWrappedEnabled;
	}

	/**
	 * 集計した数を返す。重いので、しばらくはRedisに置いたものを使う
	 */
	@bindThis
	public async fetch(userId: MiUser['id'], year: number, timeZone: string): Promise<JuiceWrappedAggregate> {
		const calendar = new JuiceWrappedCalendar(year, timeZone);
		const isYearOver = Date.now() >= calendar.end;
		// 途中経過を、年が終わったあとに使い回さないように、キーを分ける
		const key = `${CACHE_PREFIX}:${userId}:${year}:${timeZone}:${isYearOver ? 'final' : 'partial'}`;

		while (true) {
			const cached = await this.redisClient.get(key);
			if (cached != null) return JSON.parse(cached) as JuiceWrappedAggregate;

			// 重いので、1人につき同時に1つだけ集計する(年やタイムゾーンが違っても)。
			// 前のものが終わったら、同じ集計だったかもしれないので、キャッシュから見直す
			const running = this.running.get(userId);
			if (running == null) break;
			await running.catch(() => {});
		}

		const promise = this.aggregate(userId, year, calendar)
			.then(async result => {
				await this.redisClient.set(key, JSON.stringify(result), 'EX', isYearOver ? 60 * 60 * 24 : 60 * 60);
				return result;
			})
			.finally(() => {
				this.running.delete(userId);
			});
		this.running.set(userId, promise);
		return await promise;
	}

	@bindThis
	private async aggregate(userId: MiUser['id'], year: number, calendar: JuiceWrappedCalendar): Promise<JuiceWrappedAggregate> {
		const aggregatedAt = Date.now();
		const since = this.idService.gen(calendar.start - 1);
		const until = this.idService.gen(calendar.end); // まだ終わっていない年なら、いまの時刻のidになる
		const aggregator = new JuiceWrappedAggregator(userId, calendar);

		await this.readNotes(aggregator, userId, since, until);
		await this.readReactors(aggregator);
		await this.readRepliers(aggregator, userId, until);
		await this.readGivenReactions(aggregator, userId, since, until);

		const [newFollowers, profile] = await Promise.all([
			this.followingsRepository.createQueryBuilder('following')
				.where('following.followeeId = :userId', { userId })
				.andWhere('following.id > :since AND following.id < :until', { since, until })
				.getCount(),
			this.userProfilesRepository.findOneByOrFail({ userId }),
		]);

		return aggregator.finish({
			aggregatedAt,
			newFollowers,
			loginDays: profile.loggedInDates.filter(date => date.startsWith(`${year}/`)).length,
		});
	}

	@bindThis
	private async readNotes(aggregator: JuiceWrappedAggregator, userId: MiUser['id'], since: string, until: string): Promise<void> {
		// チャンネルごとの、投稿に自動で付くタグ(「連合用のハッシュタグ」)
		const { channelFederationTagPrefix } = resolveChannelFederationSettings(await this.juiceSettingsService.fetch());
		const autoTagPrefix = normalizeTag(channelFederationTagPrefix);
		const autoTags = new Map<string, string | null>();

		let cursor = since;
		while (true) {
			const rows = await this.notesRepository.createQueryBuilder('note')
				.select('note.id', 'id')
				.addSelect('CHAR_LENGTH(note.text)', 'textLength')
				.addSelect('note.cw IS NOT NULL', 'hasCw')
				.addSelect('note.replyId', 'replyId')
				.addSelect('note.replyUserId', 'replyUserId')
				.addSelect('note.renoteId', 'renoteId')
				.addSelect('note.renoteUserId', 'renoteUserId')
				.addSelect('CARDINALITY(note.fileIds)', 'fileCount')
				.addSelect('note.hasPoll', 'hasPoll')
				.addSelect('note.isNovel', 'isNovel')
				.addSelect('note.visibility', 'visibility')
				.addSelect('note.isMutualOnly', 'isMutualOnly')
				.addSelect('note.channelId', 'channelId')
				.addSelect('note.tags', 'tags')
				.addSelect('note.emojis', 'emojis')
				.addSelect('note.reactions', 'reactions')
				.addSelect('note.reactionAndUserPairCache', 'reactionAndUserPairCache')
				.addSelect('note.renoteCount', 'renoteCount')
				.addSelect('note.repliesCount', 'repliesCount')
				.where('note.userId = :userId', { userId })
				.andWhere('note.id > :cursor AND note.id < :until', { cursor, until })
				.orderBy('note.id', 'ASC')
				.limit(ROWS_PER_QUERY)
				.getRawMany<NoteRow>();

			const newChannelIds = new Set(rows.map(row => row.channelId).filter(id => id != null && !autoTags.has(id)) as string[]);
			if (newChannelIds.size > 0) {
				for (const id of newChannelIds) autoTags.set(id, null);
				const channels = await this.channelsRepository.find({
					where: { id: In([...newChannelIds]) },
					select: { id: true, federationTag: true },
				});
				for (const { id, federationTag } of channels) {
					if (federationTag != null) autoTags.set(id, normalizeTag(channelFederationHashtag(channelFederationTagPrefix, federationTag)));
				}
			}

			// まだDBに書き込まれていないリアクション
			const buffered = this.meta.enableReactionsBuffering && rows.length > 0
				? await this.reactionsBufferingService.getMany(rows.map(row => row.id))
				: null;

			for (const { visibility, isMutualOnly, ...row } of rows) {
				const deltas = buffered?.get(row.id)?.deltas ?? {};
				const hasDeltas = Object.keys(deltas).length > 0;
				aggregator.addNote({
					...row,
					...(row.channelId != null ? withoutChannelFederationTag(row, autoTags.get(row.channelId) ?? null, autoTagPrefix) : {}),
					createdAt: this.idService.parse(row.id).date.getTime(),
					isDirect: visibility === 'specified' && !isMutualOnly,
					reactions: this.reactionService.convertLegacyReactions(hasDeltas ? this.reactionsBufferingService.mergeReactions(row.reactions, deltas) : row.reactions),
					// 書き込み待ちのものがあるノートは、控えが古いので使わない(リアクションの表から数える)
					reactionAndUserPairCache: hasDeltas ? [] : row.reactionAndUserPairCache,
				});
			}

			if (rows.length < ROWS_PER_QUERY) break;
			cursor = rows[rows.length - 1].id;
		}
	}

	@bindThis
	private async readReactors(aggregator: JuiceWrappedAggregator): Promise<void> {
		for (const noteIds of chunks(aggregator.manyReactionsNoteIds, IDS_PER_QUERY)) {
			const rows = await this.noteReactionsRepository.createQueryBuilder('reaction')
				.select('reaction.userId', 'userId')
				.addSelect('COUNT(*)::int', 'count')
				.where('reaction.noteId IN (:...noteIds)', { noteIds })
				.groupBy('reaction.userId')
				.getRawMany<UserCountRow>();
			for (const row of rows) aggregator.addReactor(row.userId, row.count);
		}
	}

	@bindThis
	private async readRepliers(aggregator: JuiceWrappedAggregator, userId: MiUser['id'], until: string): Promise<void> {
		for (const noteIds of chunks(aggregator.repliedNoteIds, IDS_PER_QUERY)) {
			const rows = await this.notesRepository.createQueryBuilder('note')
				.select('note.userId', 'userId')
				.addSelect('COUNT(*)::int', 'count')
				.where('note.replyId IN (:...noteIds)', { noteIds })
				.andWhere('note.id < :until', { until })
				// 自分に見えない返信は数えない
				.andWhere('(note.visibility != \'specified\' OR :userId = ANY(note.visibleUserIds))', { userId })
				.groupBy('note.userId')
				.getRawMany<UserCountRow>();
			for (const row of rows) aggregator.addReplier(row.userId, row.count);
		}
	}

	@bindThis
	private async readGivenReactions(aggregator: JuiceWrappedAggregator, userId: MiUser['id'], since: string, until: string): Promise<void> {
		// リアクションした時刻で探せるインデックスがないので、(userId, noteId)のインデックスで、ノートの新しい順に全部読む。
		// 前の年までのノートに、その年にリアクションしたものもあるので、途中でやめられない
		let cursor = until;
		while (true) {
			const rows = await this.noteReactionsRepository.createQueryBuilder('reaction')
				.select('reaction.id', 'id')
				.addSelect('reaction.noteId', 'noteId')
				.addSelect('reaction.reaction', 'reaction')
				.where('reaction.userId = :userId', { userId })
				.andWhere('reaction.noteId < :cursor', { cursor })
				.orderBy('reaction.noteId', 'DESC')
				.limit(ROWS_PER_QUERY)
				.getRawMany<GivenReactionRow>();

			const inYear = rows.filter(row => row.id > since && row.id < until);
			for (const { reaction } of inYear) {
				aggregator.addGivenReaction(this.reactionService.convertLegacyReaction(reaction), 1);
			}
			for (const noteIds of chunks(inYear.map(row => row.noteId), IDS_PER_QUERY)) {
				const authors = await this.notesRepository.createQueryBuilder('note')
					.select('note.userId', 'userId')
					.addSelect('COUNT(*)::int', 'count')
					.where('note.id IN (:...noteIds)', { noteIds })
					.groupBy('note.userId')
					.getRawMany<UserCountRow>();
				for (const row of authors) aggregator.addReacted(row.userId, row.count);
			}

			if (rows.length < ROWS_PER_QUERY) break;
			cursor = rows[rows.length - 1].noteId;
		}
	}

	/**
	 * 名前とアイコンを出してもよい人だけにする。
	 * ミュート・ブロックは、集計したあとでも変わるので、見るたびに確かめる
	 */
	@bindThis
	public async filterPartners(partners: JuiceWrappedPartner[], userId: MiUser['id']): Promise<{ partners: JuiceWrappedPartner[]; users: Map<MiUser['id'], MiUser>; }> {
		if (partners.length === 0) return { partners: [], users: new Map() };

		const [users, muting, blocking, blockedBy, profile] = await Promise.all([
			this.usersRepository.findBy({ id: In(partners.map(partner => partner.userId)) }),
			this.cacheService.userMutingsCache.fetch(userId),
			this.cacheService.userBlockingCache.fetch(userId),
			this.cacheService.userBlockedCache.fetch(userId),
			this.cacheService.userProfileCache.fetch(userId),
		]);

		const usersMap = new Map(users
			.filter(user => !user.isSuspended && !user.isDeleted)
			.filter(user => !muting.has(user.id) && !blocking.has(user.id) && !blockedBy.has(user.id))
			.filter(user => user.host == null || !profile.mutedInstances.includes(user.host))
			.map(user => [user.id, user] as const));

		return {
			partners: partners.filter(partner => usersMap.has(partner.userId)),
			users: usersMap,
		};
	}
}
