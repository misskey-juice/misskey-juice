/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { readFile } from 'node:fs/promises';
import { setTimeout } from 'node:timers/promises';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import type { MockInstance } from 'vitest';
import type * as Bull from 'bullmq';

import { CoreModule } from '@/core/CoreModule.js';
import { GlobalModule } from '@/GlobalModule.js';
import { MUTUAL_ONLY_MAX_RECIPIENTS, NoteCreateService } from '@/core/NoteCreateService.js';
import { NoteDeleteService } from '@/core/NoteDeleteService.js';
import { NoteEntityService } from '@/core/entities/NoteEntityService.js';
import { ReactionService } from '@/core/ReactionService.js';
import { PollService } from '@/core/PollService.js';
import { DriveService } from '@/core/DriveService.js';
import { FanoutTimelineService } from '@/core/FanoutTimelineService.js';
import { QueryService } from '@/core/QueryService.js';
import { ApInboxService } from '@/core/activitypub/ApInboxService.js';
import { RECEIVER_MENTION_LIMIT } from '@/core/activitypub/misc/mutual-only-delivery.js';
import type { ILike } from '@/core/activitypub/type.js';
import { AbuseUserReportEntityService } from '@/core/entities/AbuseUserReportEntityService.js';
import { DriveFileEntityService } from '@/core/entities/DriveFileEntityService.js';
import { QueueService } from '@/core/QueueService.js';
import { UserWebhookService } from '@/core/UserWebhookService.js';
import { ModerationLogService } from '@/core/ModerationLogService.js';
import { NotificationService } from '@/core/NotificationService.js';
import { LoggerService } from '@/core/LoggerService.js';
import { IdService } from '@/core/IdService.js';
import { QueueLoggerService } from '@/queue/QueueLoggerService.js';
import { ExportClipsProcessorService } from '@/queue/processors/ExportClipsProcessorService.js';
import { ExportFavoritesProcessorService } from '@/queue/processors/ExportFavoritesProcessorService.js';
import { ExportNotesProcessorService } from '@/queue/processors/ExportNotesProcessorService.js';
import { PostScheduledNoteProcessorService } from '@/queue/processors/PostScheduledNoteProcessorService.js';
import type { DbJobDataWithUser, PostScheduledNoteJobData } from '@/queue/types.js';
import { NoteStreamingHidingService } from '@/server/api/stream/NoteStreamingHidingService.js';
import { DI } from '@/di-symbols.js';
import type { Config } from '@/config.js';
import { allSettled } from '@/misc/promise-tracker.js';
import { genRsaKeyPair } from '@/misc/gen-key-pair.js';
import type { IPoll } from '@/models/Poll.js';
import type { MiRemoteUser } from '@/models/User.js';
import type {
	AbuseUserReportsRepository,
	ChannelsRepository,
	ClipNotesRepository,
	ClipsRepository,
	FollowingsRepository,
	MiChannel,
	MiMeta,
	MiNote,
	MiUser,
	NoteDraftsRepository,
	NoteFavoritesRepository,
	NotesRepository,
	PollsRepository,
	RelaysRepository,
	UserKeypairsRepository,
	UserProfilesRepository,
	UsersRepository,
} from '@/models/_.js';

const PUBLIC = 'https://www.w3.org/ns/activitystreams#Public';
const RELAY_INBOX = 'https://relay.example/inbox';

// JUICE: 公開範囲「相互のみ」(投稿した時点で相互フォローの人を宛先にした指名のノート)
describe('公開範囲「相互のみ」', () => {
	let app: TestingModule;
	let config: Config;
	let noteCreateService: NoteCreateService;
	let noteDeleteService: NoteDeleteService;
	let noteEntityService: NoteEntityService;
	let noteStreamingHidingService: NoteStreamingHidingService;
	let reactionService: ReactionService;
	let pollService: PollService;
	let apInboxService: ApInboxService;
	let queueService: QueueService;
	let userWebhookService: UserWebhookService;
	let moderationLogService: ModerationLogService;
	let idService: IdService;
	let usersRepository: UsersRepository;
	let userProfilesRepository: UserProfilesRepository;
	let userKeypairsRepository: UserKeypairsRepository;
	let followingsRepository: FollowingsRepository;
	let notesRepository: NotesRepository;
	let pollsRepository: PollsRepository;
	let noteDraftsRepository: NoteDraftsRepository;
	let channelsRepository: ChannelsRepository;
	let relaysRepository: RelaysRepository;

	let deliverMany: MockInstance<QueueService['deliverMany']>;
	let deliver: MockInstance<QueueService['deliver']>;
	let enqueueUserWebhook: MockInstance<UserWebhookService['enqueueUserWebhook']>;

	/** 投稿する人 */
	let alice: MiUser;
	/** このサーバーの、aliceと相互フォローの人 */
	let bob: MiUser;
	/** このサーバーの、aliceをフォローしているだけの人 */
	let dave: MiUser;
	/** a.example の、aliceと相互フォローの人(2人。同じ共有inbox) */
	let remoteA1: MiUser;
	let remoteA2: MiUser;
	/** b.example の、aliceと相互フォローの人(共有inboxなし) */
	let remoteB1: MiUser;
	/** c.example の、aliceをフォローしているだけの人 */
	let remoteFollower: MiUser;
	/** d.example の、aliceと相互フォローだが凍結されている人 */
	let remoteSuspended: MiUser;
	/** e.example の、aliceがフォローしているだけの人 */
	let remoteFollowee: MiUser;

	async function createUser(data: Partial<MiUser> = {}): Promise<MiUser> {
		const user = await usersRepository
			.insert({
				id: idService.gen(),
				username: 'username',
				usernameLower: (data.username ?? 'username').toLowerCase(),
				...data,
			})
			.then(x => usersRepository.findOneByOrFail(x.identifiers[0]));

		await userProfilesRepository.insert({
			userId: user.id,
		});

		return user;
	}

	function createRemoteUser(host: string, username: string, withSharedInbox = true): Promise<MiUser> {
		return createUser({
			username,
			host,
			uri: `https://${host}/users/${username}`,
			inbox: `https://${host}/users/${username}/inbox`,
			sharedInbox: withSharedInbox ? `https://${host}/inbox` : null,
			// 本文でメンションしたときに、ユーザーの情報を取り直しに行かせない
			lastFetchedAt: new Date(),
		});
	}

	async function follow(follower: MiUser, followee: MiUser): Promise<void> {
		await followingsRepository.insert({
			id: idService.gen(),
			followerId: follower.id,
			followeeId: followee.id,
			followerHost: follower.host,
			followerInbox: follower.inbox,
			followerSharedInbox: follower.sharedInbox,
			followeeHost: followee.host,
			followeeInbox: followee.inbox,
			followeeSharedInbox: followee.sharedInbox,
		});
	}

	async function mutualFollow(a: MiUser, b: MiUser): Promise<void> {
		await follow(a, b);
		await follow(b, a);
	}

	/** aliceと相互フォローの、このサーバーの人を、まとめて作る */
	async function createMutuals(count: number): Promise<{ id: MiUser['id'] }[]> {
		const users = Array.from({ length: count }, (_, i) => ({
			id: idService.gen(),
			username: `mutual${i}`,
			usernameLower: `mutual${i}`,
		}));
		await usersRepository.insert(users);
		await followingsRepository.insert(users.flatMap(user => [
			{ id: idService.gen(), followerId: alice.id, followeeId: user.id },
			{ id: idService.gen(), followerId: user.id, followeeId: alice.id },
		]));
		return users;
	}

	async function createNote(user: MiUser, data: {
		text: string | null;
		isMutualOnly?: boolean;
		visibility?: string;
		visibleUserIds?: MiUser['id'][];
		replyId?: MiNote['id'];
		renoteId?: MiNote['id'];
		poll?: IPoll;
		localOnly?: boolean;
		channelId?: MiChannel['id'];
	}): Promise<MiNote> {
		const note = await noteCreateService.fetchAndCreate(user, {
			createdAt: new Date(),
			replyId: data.replyId ?? null,
			renoteId: data.renoteId ?? null,
			fileIds: [],
			text: data.text,
			cw: null,
			visibility: data.visibility ?? 'public',
			visibleUserIds: data.visibleUserIds ?? [],
			isMutualOnly: data.isMutualOnly,
			channelId: data.channelId ?? null,
			localOnly: data.localOnly ?? false,
			isAIGenerated: false,
			hideFromMediaTimeline: false,
			isNovel: false,
			reactionAcceptance: null,
			poll: data.poll ?? null,
		});
		// 投稿のあとの処理(配送など)は待たずに返ってくるので、終わるのを待つ
		await settle();
		return await notesRepository.findOneByOrFail({ id: note.id });
	}

	/** 待たずに始まった処理(配送・通知など)が終わるのを待つ */
	async function settle(): Promise<void> {
		await setTimeout(300);
		await allSettled();
	}

	/** これまでに配送のキューへ入れたもの */
	function deliveries() {
		return deliverMany.mock.calls.map(([, content, inboxes]) => ({
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			activity: content as any,
			inboxes: [...inboxes.entries()],
		}));
	}

	function deliveriesTo(inbox: string) {
		return deliveries().filter(d => d.inboxes.some(([url]) => url === inbox));
	}

	function deliveryTo(inbox: string) {
		const found = deliveriesTo(inbox);
		expect(found.length, `deliveries to ${inbox}`).toBe(1);
		return found[0];
	}

	function deliveredInboxes(): string[] {
		return deliveries().flatMap(d => d.inboxes.map(([url]) => url)).sort();
	}

	beforeAll(async () => {
		app = await Test.createTestingModule({
			imports: [GlobalModule, CoreModule],
		}).compile();
		await app.init();
		app.enableShutdownHooks();

		config = app.get<Config>(DI.config);
		noteCreateService = app.get<NoteCreateService>(NoteCreateService);
		noteDeleteService = app.get<NoteDeleteService>(NoteDeleteService);
		noteEntityService = app.get<NoteEntityService>(NoteEntityService);
		reactionService = app.get<ReactionService>(ReactionService);
		pollService = app.get<PollService>(PollService);
		apInboxService = app.get<ApInboxService>(ApInboxService);
		queueService = app.get<QueueService>(QueueService);
		userWebhookService = app.get<UserWebhookService>(UserWebhookService);
		moderationLogService = app.get<ModerationLogService>(ModerationLogService);
		idService = app.get<IdService>(IdService);
		usersRepository = app.get<UsersRepository>(DI.usersRepository);
		userProfilesRepository = app.get<UserProfilesRepository>(DI.userProfilesRepository);
		userKeypairsRepository = app.get<UserKeypairsRepository>(DI.userKeypairsRepository);
		followingsRepository = app.get<FollowingsRepository>(DI.followingsRepository);
		notesRepository = app.get<NotesRepository>(DI.notesRepository);
		pollsRepository = app.get<PollsRepository>(DI.pollsRepository);
		noteDraftsRepository = app.get<NoteDraftsRepository>(DI.noteDraftsRepository);
		channelsRepository = app.get<ChannelsRepository>(DI.channelsRepository);
		relaysRepository = app.get<RelaysRepository>(DI.relaysRepository);
		noteStreamingHidingService = new NoteStreamingHidingService(app.get<MiMeta>(DI.meta), noteEntityService);

		// リレーへ配送されないことを確かめるために、承認済みのリレーを1つ置いておく
		// (リレーの一覧はキャッシュされるので、最初の投稿より前に入れる)
		await relaysRepository.insert({ id: idService.gen(), inbox: RELAY_INBOX, status: 'accepted' });
	});

	afterAll(async () => {
		await allSettled();
		await relaysRepository.deleteAll();
		await app.close();
	});

	beforeEach(async () => {
		// 実際のキューには入れずに、何をどこへ配送しようとしたかだけを見る
		deliverMany = vi.spyOn(queueService, 'deliverMany').mockResolvedValue(null);
		deliver = vi.spyOn(queueService, 'deliver').mockImplementation(async () => null as never);
		// Webhookに何を渡そうとしたかを見る
		enqueueUserWebhook = vi.spyOn(userWebhookService, 'enqueueUserWebhook').mockResolvedValue([]);

		alice = await createUser({ username: 'alice' });
		bob = await createUser({ username: 'bob' });
		dave = await createUser({ username: 'dave' });
		remoteA1 = await createRemoteUser('a.example', 'a1');
		remoteA2 = await createRemoteUser('a.example', 'a2');
		remoteB1 = await createRemoteUser('b.example', 'b1', false);
		remoteFollower = await createRemoteUser('c.example', 'c1');
		remoteSuspended = await createRemoteUser('d.example', 'd1');
		remoteFollowee = await createRemoteUser('e.example', 'e1');
		await usersRepository.update(remoteSuspended.id, { isSuspended: true });

		// リレーへ配送するときの署名に使う
		const keypair = await genRsaKeyPair();
		await userKeypairsRepository.insert({ userId: alice.id, publicKey: keypair.publicKey, privateKey: keypair.privateKey });

		await mutualFollow(alice, bob);
		await mutualFollow(alice, remoteA1);
		await mutualFollow(alice, remoteA2);
		await mutualFollow(alice, remoteB1);
		await mutualFollow(alice, remoteSuspended);
		await follow(dave, alice);
		await follow(remoteFollower, alice);
		await follow(alice, remoteFollowee);
	});

	afterEach(async () => {
		await settle();
		await noteDraftsRepository.deleteAll();
		await notesRepository.deleteAll();
		await channelsRepository.deleteAll();
		await followingsRepository.deleteAll();
		await userKeypairsRepository.deleteAll();
		await userProfilesRepository.deleteAll();
		await usersRepository.deleteAll();
		vi.restoreAllMocks();
	});

	describe('投稿', () => {
		test('投稿した時点で相互フォローの人(凍結されている人は除く)を宛先にした、指名のノートになる', async () => {
			// visibilityの指定は使わない
			const note = await createNote(alice, { text: 'hello', isMutualOnly: true, visibility: 'public' });

			expect(note.visibility).toBe('specified');
			expect(note.isMutualOnly).toBe(true);
			expect([...note.visibleUserIds].sort()).toStrictEqual([bob.id, remoteA1.id, remoteA2.id, remoteB1.id].sort());
			// 宛先の人は、メンションにしない
			expect(note.mentions).toStrictEqual([]);
		});

		test('投稿したあとで相互フォローになった人は、宛先に入らない', async () => {
			const note = await createNote(alice, { text: 'hello', isMutualOnly: true });
			await follow(alice, dave);

			const after = await notesRepository.findOneByOrFail({ id: note.id });
			expect(after.visibleUserIds).not.toContain(dave.id);
			expect(await noteEntityService.isVisibleForMe(after, dave.id)).toBe(false);
		});

		test('相互フォローの人が多すぎるときは、投稿させない', async () => {
			// すでに相互フォローの人が4人いるので、合わせて上限+1人にする
			const extra = await createMutuals(MUTUAL_ONLY_MAX_RECIPIENTS + 1 - 4);

			await expect(createNote(alice, { text: 'hello', isMutualOnly: true })).rejects.toMatchObject({
				id: 'd6128344-fe25-4224-bd99-108afe5f77c6',
			});

			// ちょうど上限の人数なら投稿できる
			await followingsRepository.delete({ followerId: extra[0].id, followeeId: alice.id });
			const note = await createNote(alice, { text: 'hello', isMutualOnly: true });
			expect(note.visibleUserIds.length).toBe(MUTUAL_ONLY_MAX_RECIPIENTS);

			// 届け先が多いので、投稿のあとの処理が終わるのを長めに待つ
			await setTimeout(1500);
		});

		test('指名のノートへの返信は、visibilityを指定しなくても「相互のみ」にできる', async () => {
			const target = await createNote(bob, { text: 'dm', visibility: 'specified', visibleUserIds: [alice.id] });

			const note = await createNote(alice, { text: 'reply', isMutualOnly: true, replyId: target.id });

			expect(note.visibility).toBe('specified');
			expect(note.isMutualOnly).toBe(true);
		});

		test('本文でメンションした人は、相互フォローでなくても宛先に入る', async () => {
			const note = await createNote(alice, { text: `@${dave.username} hello`, isMutualOnly: true });

			expect([...note.visibleUserIds].sort()).toStrictEqual([bob.id, dave.id, remoteA1.id, remoteA2.id, remoteB1.id].sort());
			// メンションになるのは、本文でメンションした人だけ
			expect(note.mentions).toStrictEqual([dave.id]);
			expect(await noteEntityService.isVisibleForMe(note, dave.id)).toBe(true);
			// その人にも、ほかの宛先の人は渡さない
			expect((await noteEntityService.pack(note, dave)).visibleUserIds).toStrictEqual([dave.id]);
		});

		test('返信先を書いた人は、相互フォローでなくても宛先に入る', async () => {
			// (daveには配送の署名に使う鍵を用意していないので、連合なしで投稿させる)
			const target = await createNote(dave, { text: 'hi', visibility: 'public', localOnly: true });

			const note = await createNote(alice, { text: 'reply', isMutualOnly: true, replyId: target.id });

			expect([...note.visibleUserIds].sort()).toStrictEqual([bob.id, dave.id, remoteA1.id, remoteA2.id, remoteB1.id].sort());
			expect(note.mentions).toStrictEqual([dave.id]);
		});

		test('投稿した本人は宛先に入れない(自分への返信・自分へのメンションでも)。本人のホームタイムラインには残る', async () => {
			const push = vi.spyOn(app.get<FanoutTimelineService>(FanoutTimelineService), 'push');
			const homeTimelinesOf = (note: MiNote) => push.mock.calls
				.filter(([key, id]) => id === note.id && key.startsWith('homeTimeline:'))
				.map(([key]) => key.slice('homeTimeline:'.length))
				.sort();

			const first = await createNote(alice, { text: 'first', isMutualOnly: true });
			const second = await createNote(alice, { text: `@${alice.username} second`, isMutualOnly: true, replyId: first.id });

			for (const note of [first, second]) {
				expect(note.visibleUserIds).not.toContain(alice.id);
				expect(await noteEntityService.isVisibleForMe(note, alice.id)).toBe(true);
				// 本人と、aliceをフォローしている宛先の人(このサーバーの人)のホームに出る。宛先に入っていないdaveのホームには出ない
				expect(homeTimelinesOf(note)).toStrictEqual([alice.id, bob.id].sort());
			}
		});
	});

	describe('宛先の一覧', () => {
		test('投稿した人にも、宛先の一覧は渡さない', async () => {
			const note = await createNote(alice, { text: 'hello', isMutualOnly: true });

			const packed = await noteEntityService.pack(note, alice);

			expect(packed.text).toBe('hello');
			expect(packed.isMutualOnly).toBe(true);
			expect(packed.visibleUserIds).toStrictEqual([]);
		});

		test('宛先の人には、その人自身だけを渡す(ほかの相互フォローの人は渡さない)', async () => {
			const note = await createNote(alice, { text: 'hello', isMutualOnly: true });

			const packed = await noteEntityService.pack(note, bob);

			expect(packed.text).toBe('hello');
			expect(packed.isMutualOnly).toBe(true);
			expect(packed.visibleUserIds).toStrictEqual([bob.id]);
		});

		test('宛先に入っていない人・ログインしていない人には、ノートの中身も宛先も渡さない', async () => {
			const note = await createNote(alice, { text: 'hello', isMutualOnly: true });

			for (const viewer of [dave, null]) {
				const packed = await noteEntityService.pack(note, viewer);
				expect(packed.isHidden).toBe(true);
				expect(packed.text).toBeNull();
				expect(packed.visibleUserIds).toBeUndefined();
			}
		});

		test('返信先として入っているときも、宛先を絞る', async () => {
			const note = await createNote(alice, { text: 'hello', isMutualOnly: true });
			const reply = await createNote(bob, { text: 'reply', visibility: 'specified', visibleUserIds: [alice.id], replyId: note.id });

			const forBob = await noteEntityService.pack(reply, bob, { detail: true });
			expect(forBob.reply!.visibleUserIds).toStrictEqual([bob.id]);

			const forAlice = await noteEntityService.pack(reply, alice, { detail: true });
			expect(forAlice.reply!.text).toBe('hello');
			expect(forAlice.reply!.visibleUserIds).toStrictEqual([]);
		});

		test('「相互のみ」ではない指名のノートの宛先は、これまで通りそのまま渡す', async () => {
			const note = await createNote(alice, { text: 'dm', visibility: 'specified', visibleUserIds: [bob.id, dave.id] });

			const packed = await noteEntityService.pack(note, bob);

			expect(packed.isMutualOnly).toBeUndefined();
			expect([...packed.visibleUserIds!].sort()).toStrictEqual([bob.id, dave.id].sort());
		});

		test('ストリーミングでも、見る人ごとに宛先を絞る', async () => {
			const note = await createNote(alice, { text: 'hello', isMutualOnly: true });
			// ストリーミングに流すノートは、隠す処理をしないでpackしたもの(宛先はぜんぶ入っている)
			const published = await noteEntityService.pack(note, null, { skipHide: true });
			expect(published.visibleUserIds!.length).toBe(4);

			// 投稿した人にも、一覧は渡さない
			const forAlice = await noteStreamingHidingService.filter(published, alice.id);
			expect(forAlice!.text).toBe('hello');
			expect(forAlice!.visibleUserIds).toStrictEqual([]);

			// 宛先の人には、その人自身だけ
			const forBob = await noteStreamingHidingService.filter(published, bob.id);
			expect(forBob!.text).toBe('hello');
			expect(forBob!.visibleUserIds).toStrictEqual([bob.id]);

			// 宛先に入っていない人には、中身も宛先も渡さない
			const forDave = await noteStreamingHidingService.filter(published, dave.id);
			expect(forDave!.isHidden).toBe(true);
			expect(forDave!.visibleUserIds).toBeUndefined();

			// 元のノートは書き換えない(ほかの人に流すのに使う)
			expect(published.visibleUserIds!.length).toBe(4);
		});

		test('ストリーミングで、返信先として入っているときも宛先を絞る', async () => {
			const note = await createNote(alice, { text: 'hello', isMutualOnly: true });
			const reply = await createNote(bob, { text: 'reply', visibility: 'specified', visibleUserIds: [alice.id], replyId: note.id });
			const published = await noteEntityService.pack(reply, null, { skipHide: true, detail: true });
			expect(published.reply!.visibleUserIds!.length).toBe(4);

			const forBob = await noteStreamingHidingService.filter(published, bob.id);
			expect(forBob!.text).toBe('reply');
			expect(forBob!.reply!.visibleUserIds).toStrictEqual([bob.id]);

			const forAlice = await noteStreamingHidingService.filter(published, alice.id);
			expect(forAlice!.reply!.text).toBe('hello');
			expect(forAlice!.reply!.visibleUserIds).toStrictEqual([]);

			// 元のノートは書き換えない
			expect(published.reply!.visibleUserIds!.length).toBe(4);
		});

		test('Webhookに渡すノートでも、宛先を絞る(返信先に入っているものも)', async () => {
			const note = await createNote(alice, { text: 'hello', isMutualOnly: true });
			await createNote(bob, { text: 'reply', visibility: 'specified', visibleUserIds: [alice.id], replyId: note.id });

			const payloadOf = (userId: MiUser['id'], text: string) => {
				const found = enqueueUserWebhook.mock.calls
					.filter(([id, type]) => id === userId && type === 'note')
					// eslint-disable-next-line @typescript-eslint/no-explicit-any
					.map(call => (call[2] as any).note)
					.filter(n => n.text === text);
				expect(found.length, `note webhook of ${text}`).toBe(1);
				return found[0];
			};

			// 投稿した人自身のWebhookにも、一覧は入れない
			expect(payloadOf(alice.id, 'hello').visibleUserIds).toStrictEqual([]);

			// 返信した人のWebhookには、返信先の宛先として、その人自身だけを入れる
			const forBob = payloadOf(bob.id, 'reply');
			expect(forBob.reply.text).toBe('hello');
			expect(forBob.reply.visibleUserIds).toStrictEqual([bob.id]);
			// 返信そのもの(ふつうの指名)の宛先は、そのまま
			expect(forBob.visibleUserIds).toStrictEqual([alice.id]);
		});

		test('返信・メンション・引用された人のWebhookにも、その人自身だけを入れる', async () => {
			const target = await createNote(bob, { text: 'target', visibility: 'public', localOnly: true });
			enqueueUserWebhook.mockClear();

			await createNote(alice, { text: 'reply', isMutualOnly: true, replyId: target.id });
			await createNote(alice, { text: 'quote', isMutualOnly: true, renoteId: target.id });
			await createNote(alice, { text: `@${dave.username} mention`, isMutualOnly: true });

			for (const [user, type, text] of [
				[bob, 'reply', 'reply'],
				[bob, 'renote', 'quote'],
				[dave, 'mention', `@${dave.username} mention`],
			] as const) {
				const found = enqueueUserWebhook.mock.calls
					.filter(([id, t]) => id === user.id && t === type)
					// eslint-disable-next-line @typescript-eslint/no-explicit-any
					.map(call => (call[2] as any).note)
					.filter(n => n.text === text);
				expect(found.length, `${type} webhook`).toBe(1);
				expect(found[0].visibleUserIds).toStrictEqual([user.id]);
			}
		});

		test('通報の画面でモデレーターに見せるノートにも、宛先の一覧は入れない', async () => {
			const abuseUserReportsRepository = app.get<AbuseUserReportsRepository>(DI.abuseUserReportsRepository);
			const note = await createNote(alice, { text: 'hello', isMutualOnly: true });
			const direct = await createNote(alice, { text: 'dm', visibility: 'specified', visibleUserIds: [bob.id] });

			const packedTargetOf = async (target: MiNote) => {
				const id = idService.gen();
				await abuseUserReportsRepository.insert({ id, targetUserId: alice.id, reporterId: bob.id, comment: '', targetType: 'note', targetNoteId: target.id });
				return (await app.get<AbuseUserReportEntityService>(AbuseUserReportEntityService).pack(id)).targetNote!;
			};

			const forMutualOnly = await packedTargetOf(note);
			expect(forMutualOnly.text).toBe('hello');
			expect(forMutualOnly.visibleUserIds).toStrictEqual([]);
			// ふつうの指名のノートは、これまで通り
			expect((await packedTargetOf(direct)).visibleUserIds).toStrictEqual([bob.id]);
		});
	});

	describe('エクスポート', () => {
		/** エクスポートしたファイルの中身 */
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		async function exportOf(user: MiUser, run: (job: Bull.Job<DbJobDataWithUser>) => Promise<void>): Promise<any[]> {
			// ドライブには入れずに、入れようとしたファイルの中身だけを見る
			let content: string | null = null;
			vi.spyOn(app.get<DriveService>(DriveService), 'addFile').mockImplementation(async ({ path }) => {
				content = await readFile(path, 'utf-8');
				return { id: idService.gen() } as never;
			});
			vi.spyOn(app.get<NotificationService>(NotificationService), 'createNotification').mockImplementation(() => undefined as never);

			await run({ data: { user: { id: user.id } }, updateProgress: async () => {} } as unknown as Bull.Job<DbJobDataWithUser>);

			expect(content).not.toBeNull();
			return JSON.parse(content!);
		}

		test('クリップとお気に入りには、宛先の一覧を入れない(エクスポートする人自身だけ)', async () => {
			const note = await createNote(alice, { text: 'hello', isMutualOnly: true });
			const clipId = idService.gen();
			const queueLoggerService = new QueueLoggerService(app.get<LoggerService>(LoggerService));
			await app.get<ClipsRepository>(DI.clipsRepository).insert({ id: clipId, userId: bob.id, name: 'clip' });
			await app.get<ClipNotesRepository>(DI.clipNotesRepository).insert({ id: idService.gen(), noteId: note.id, clipId });
			await app.get<NoteFavoritesRepository>(DI.noteFavoritesRepository).insert({ id: idService.gen(), noteId: note.id, userId: bob.id });

			const clips = await exportOf(bob, job => new ExportClipsProcessorService(
				usersRepository,
				pollsRepository,
				app.get<ClipsRepository>(DI.clipsRepository),
				app.get<ClipNotesRepository>(DI.clipNotesRepository),
				app.get<DriveService>(DriveService),
				queueLoggerService,
				app.get<QueryService>(QueryService),
				idService,
				app.get<NotificationService>(NotificationService),
			).process(job));
			expect(clips.length).toBe(1);
			expect(clips[0].clipNotes.length).toBe(1);
			expect(clips[0].clipNotes[0].note.text).toBe('hello');
			expect(clips[0].clipNotes[0].note.visibleUserIds).toStrictEqual([bob.id]);

			const favorites = await exportOf(bob, job => new ExportFavoritesProcessorService(
				usersRepository,
				pollsRepository,
				app.get<NoteFavoritesRepository>(DI.noteFavoritesRepository),
				app.get<DriveService>(DriveService),
				queueLoggerService,
				app.get<QueryService>(QueryService),
				idService,
				app.get<NotificationService>(NotificationService),
			).process(job));
			expect(favorites.length).toBe(1);
			expect(favorites[0].note.text).toBe('hello');
			expect(favorites[0].note.visibleUserIds).toStrictEqual([bob.id]);
		});

		test('本人が自分のノートをエクスポートしたファイルには、宛先の一覧も入る', async () => {
			const note = await createNote(alice, { text: 'hello', isMutualOnly: true });

			const notes = await exportOf(alice, job => new ExportNotesProcessorService(
				usersRepository,
				pollsRepository,
				notesRepository,
				app.get<DriveService>(DriveService),
				new QueueLoggerService(app.get<LoggerService>(LoggerService)),
				app.get<DriveFileEntityService>(DriveFileEntityService),
				idService,
				app.get<NotificationService>(NotificationService),
			).process(job));

			expect(notes.length).toBe(1);
			expect(notes[0].text).toBe('hello');
			expect(notes[0].visibleUserIds).toStrictEqual(note.visibleUserIds);
		});
	});

	describe('連合', () => {
		test('届け先のサーバーごとに、そのサーバーにいる宛先の人だけを宛先に書いて送る', async () => {
			const note = await createNote(alice, { text: 'hello', isMutualOnly: true });

			// a.example には、共有inboxへ1回だけ。b.example には、その人のinboxへ
			expect(deliveredInboxes()).toStrictEqual([
				'https://a.example/inbox',
				'https://b.example/users/b1/inbox',
			]);

			const toA = deliveryTo('https://a.example/inbox');
			expect(toA.inboxes).toStrictEqual([['https://a.example/inbox', true]]);
			expect(toA.activity.type).toBe('Create');
			expect([...toA.activity.to].sort()).toStrictEqual([remoteA1.uri, remoteA2.uri].sort());
			expect(toA.activity.object.id.endsWith(`/notes/${note.id}`)).toBe(true);
			expect([...toA.activity.object.to].sort()).toStrictEqual([remoteA1.uri, remoteA2.uri].sort());
			expect(toA.activity.object.cc ?? []).toStrictEqual([]);
			// 宛先の人はメンションにしない
			expect(toA.activity.object.tag.filter((t: { type: string }) => t.type === 'Mention')).toStrictEqual([]);

			const toB = deliveryTo('https://b.example/users/b1/inbox');
			expect(toB.inboxes).toStrictEqual([['https://b.example/users/b1/inbox', false]]);
			expect(toB.activity.to).toStrictEqual([remoteB1.uri]);
			expect(toB.activity.object.to).toStrictEqual([remoteB1.uri]);

			// どのサーバーにも、公開・フォロワーあてとしては送らない
			for (const { activity } of deliveries()) {
				const audience = [...activity.to, ...(activity.cc ?? []), ...activity.object.to, ...(activity.object.cc ?? [])];
				expect(audience).not.toContain(PUBLIC);
				expect(audience.some((x: string) => x.endsWith('/followers'))).toBe(false);
			}

			// リレーには送らない
			expect(deliver).not.toHaveBeenCalled();
		});

		test('本文でメンションした人のサーバーにも送り、メンションした人はどのサーバーあてにも宛先に書く', async () => {
			// remoteFollower は相互フォローではないが、本文でメンションしている
			await createNote(alice, { text: `@${remoteFollower.username}@${remoteFollower.host} hello`, isMutualOnly: true });

			expect(deliveredInboxes()).toStrictEqual([
				'https://a.example/inbox',
				'https://b.example/users/b1/inbox',
				'https://c.example/inbox',
			]);

			const toC = deliveryTo('https://c.example/inbox');
			// 相互フォローの人は、ほかのサーバーあてのものには書かない
			expect(toC.activity.object.to).toStrictEqual([remoteFollower.uri]);
			expect(toC.activity.object.tag.filter((t: { type: string }) => t.type === 'Mention').map((t: { href: string }) => t.href)).toStrictEqual([remoteFollower.uri]);

			const toA = deliveryTo('https://a.example/inbox');
			expect([...toA.activity.object.to].sort()).toStrictEqual([remoteFollower.uri, remoteA1.uri, remoteA2.uri].sort());
		});

		test('連合なしで投稿したものは、送らない', async () => {
			await createNote(alice, { text: 'hello', isMutualOnly: true, localOnly: true });

			expect(deliverMany).not.toHaveBeenCalled();
			expect(deliver).not.toHaveBeenCalled();
		});

		test('中身のないRenoteは、送らない', async () => {
			const target = await createNote(alice, { text: 'public', visibility: 'public' });
			deliverMany.mockClear();
			deliver.mockClear();

			const renote = await noteCreateService.fetchAndCreate(alice, {
				createdAt: new Date(),
				replyId: null,
				renoteId: target.id,
				fileIds: [],
				text: null,
				cw: null,
				visibility: 'public',
				visibleUserIds: [],
				isMutualOnly: true,
				channelId: null,
				localOnly: false,
				isAIGenerated: false,
				hideFromMediaTimeline: false,
				isNovel: false,
				reactionAcceptance: null,
				poll: null,
			});
			await settle();

			expect(renote.isMutualOnly).toBe(true);
			expect(deliverMany).not.toHaveBeenCalled();
			expect(deliver).not.toHaveBeenCalled();
		});

		test('(比較) 公開のノートは、これまで通りフォロワーとリレーに送る', async () => {
			await createNote(alice, { text: 'public', visibility: 'public' });

			expect(deliveredInboxes()).toStrictEqual([
				'https://a.example/inbox',
				'https://b.example/users/b1/inbox',
				'https://c.example/inbox',
				'https://d.example/inbox',
			]);
			expect(deliver.mock.calls.map(call => call[2])).toStrictEqual([RELAY_INBOX]);
		});
	});

	describe('同じサーバーに宛先の人が多いとき', () => {
		/** 宛先の人が大勢いるサーバー */
		const BIG = 'https://big.example';
		const BIG_INBOX = `${BIG}/inbox`;
		/** 受け取るサーバー(このサーバーに代わりをさせる)から見た、送るサーバー */
		const ORIGIN = 'https://origin.example';

		const poll: IPoll = { choices: ['a', 'b'], multiple: false, expiresAt: null };

		/**
		 * aliceと相互フォローの、big.example の人をまとめて作る。
		 * 受け取る側の役もさせるので、同じidの、このサーバーの人を先に作っておく(URIの最後がそのidになる)
		 */
		async function createBigServerMutuals(count: number): Promise<{ receivers: MiUser['id'][]; uris: string[] }> {
			const receivers = Array.from({ length: count }, () => idService.gen());
			await usersRepository.insert(receivers.map((id, i) => ({ id, username: `receiver${i}`, usernameLower: `receiver${i}` })));
			await userProfilesRepository.insert(receivers.map(userId => ({ userId })));

			const users: MiUser[] = [];
			for (const [i, id] of receivers.entries()) {
				users.push(await createUser({
					username: `big${i}`,
					host: 'big.example',
					uri: `${BIG}/users/${id}`,
					inbox: `${BIG}/users/${id}/inbox`,
					sharedInbox: BIG_INBOX,
					lastFetchedAt: new Date(),
				}));
			}
			for (const user of users) await mutualFollow(alice, user);

			return { receivers, uris: users.map(user => user.uri!) };
		}

		/** big.example の人を1人だけ作る(aliceとはフォローの関係がない)。受け取る側の役の人も、上と同じように作る */
		async function createBigServerUser(username: string): Promise<{ receiver: MiUser['id']; remote: MiUser }> {
			const receiver = idService.gen();
			await usersRepository.insert({ id: receiver, username, usernameLower: username });
			await userProfilesRepository.insert({ userId: receiver });
			const remote = await createUser({
				username,
				host: 'big.example',
				uri: `${BIG}/users/${receiver}`,
				inbox: `${BIG}/users/${receiver}/inbox`,
				sharedInbox: BIG_INBOX,
				lastFetchedAt: new Date(),
			});
			return { receiver, remote };
		}

		/** 受け取るサーバーから見た、alice */
		async function createAliceAsRemote(): Promise<MiRemoteUser> {
			return await createUser({
				username: 'alice',
				host: 'origin.example',
				uri: `${ORIGIN}/users/${alice.id}`,
				inbox: `${ORIGIN}/users/${alice.id}/inbox`,
				lastFetchedAt: new Date(),
			}) as MiRemoteUser;
		}

		/** 送ったアクティビティを、big.example に届いたときの形にする(このサーバーを big.example に、送る側を別のサーバーに見立てる) */
		function asReceivedByBigServer<T>(activity: T): T {
			return JSON.parse(JSON.stringify(activity)
				.replaceAll(config.url, ORIGIN)
				.replaceAll(BIG, config.url));
		}

		/** これまでに big.example へ送ったものを、受け取る側で処理する。返すのは、受け取る側にあるaliceのノート */
		async function receiveOnBigServer(remoteAlice: MiRemoteUser): Promise<MiNote[]> {
			const activities = deliveriesTo(BIG_INBOX).map(d => asReceivedByBigServer(d.activity));
			deliverMany.mockClear();
			for (const activity of activities) await apInboxService.performActivity(remoteAlice, activity);
			await settle();
			return await notesRepository.findBy({ userId: remoteAlice.id });
		}

		/** そのうち、その人に見えるノートの数 */
		async function countVisible(notes: MiNote[], userId: MiUser['id']): Promise<number> {
			const visible = await Promise.all(notes.map(n => noteEntityService.isVisibleForMe(n, userId)));
			return visible.filter(v => v).length;
		}

		test('1つのノートの宛先が上限を超えないように、何組かに分けて送る。どの人も1つの組にだけ入る', async () => {
			const { uris } = await createBigServerMutuals(RECEIVER_MENTION_LIMIT + 5);

			const note = await createNote(alice, { text: 'hello', isMutualOnly: true });

			const toBig = deliveriesTo(BIG_INBOX);
			expect(toBig.map(d => d.activity.object.to.length)).toStrictEqual([RECEIVER_MENTION_LIMIT, 5]);
			expect(toBig.flatMap(d => d.activity.object.to).sort()).toStrictEqual([...uris].sort());
			for (const d of toBig) expect(d.activity.to).toStrictEqual(d.activity.object.to);

			// 受け取る側に別のノートとして扱わせるため、2組めからはURIを変える
			const noteUri = `${config.url}/notes/${note.id}`;
			expect(toBig.map(d => d.activity.object.id)).toStrictEqual([noteUri, `${noteUri}?audience=1`]);
			expect(new Set(toBig.map(d => d.activity.id)).size).toBe(2);
			// 中身は同じ
			expect(toBig.map(d => d.activity.object.content)).toStrictEqual([toBig[0].activity.object.content, toBig[0].activity.object.content]);

			// 宛先の人が少ないサーバーには、これまで通り1つだけ
			expect(deliveryTo('https://a.example/inbox').activity.object.id).toBe(noteUri);
		});

		test('Misskey 系のサーバーは、宛先が多すぎるノートを受け取らない(分けて送る理由)', async () => {
			await createBigServerMutuals(RECEIVER_MENTION_LIMIT + 1);
			await createNote(alice, { text: 'hello', isMutualOnly: true });
			const [first, second] = deliveriesTo(BIG_INBOX).map(d => asReceivedByBigServer(d.activity));
			const remoteAlice = await createAliceAsRemote();

			// 分けないで送ったとしたら
			const to = [...first.object.to, ...second.object.to];
			await expect(apInboxService.performActivity(remoteAlice, { ...first, to, object: { ...first.object, to } }))
				.rejects.toMatchObject({ id: '9f466dab-c856-48cd-9e65-ff90ff750580' });
			expect(await notesRepository.countBy({ userId: remoteAlice.id })).toBe(0);
		});

		test('受け取る側では、どの人にもノートが1つだけ見える。投票の更新と削除も、ぜんぶの組に届く', async () => {
			const { receivers } = await createBigServerMutuals(RECEIVER_MENTION_LIMIT * 2 + 1);
			// 本文でメンションした人も big.example にいる(相互フォローではない)
			const { receiver: mentionedId } = await createBigServerUser('mentioned');
			const remoteAlice = await createAliceAsRemote();

			const note = await createNote(alice, { text: '@mentioned@big.example hello', isMutualOnly: true, poll });
			const received = await receiveOnBigServer(remoteAlice);
			expect(received.length).toBe(3);
			for (const n of received) expect(n.visibility).toBe('specified');
			for (const id of [...receivers, mentionedId]) expect(await countVisible(received, id), id).toBe(1);
			// メンションした人に見えるのは、メンションの付いた元のノート
			expect(received.find(n => n.visibleUserIds.includes(mentionedId))!.uri).toBe(`${ORIGIN}/notes/${note.id}`);

			await pollService.vote(bob, note, 1);
			await pollService.deliverQuestionUpdate(note.id);
			await settle();
			const updateIds = deliveriesTo(BIG_INBOX).map(d => d.activity.id);
			expect(new Set(updateIds).size).toBe(3);
			await receiveOnBigServer(remoteAlice);
			for (const n of received) expect((await pollsRepository.findOneByOrFail({ noteId: n.id })).votes).toStrictEqual([0, 1]);

			await noteDeleteService.delete(alice, note);
			await settle();
			expect(await receiveOnBigServer(remoteAlice)).toStrictEqual([]);
		});

		test('返信先の人がそのサーバーにいても、返信先の人に見えるノートは1つだけ', async () => {
			const { receivers } = await createBigServerMutuals(RECEIVER_MENTION_LIMIT + 1);
			const { receiver: authorId, remote: author } = await createBigServerUser('author');
			const remoteAlice = await createAliceAsRemote();
			// 返信先のノート。big.example にある元のノートと、このサーバーに届いているもの
			const target = idService.gen();
			await notesRepository.insert({ id: target, userId: authorId, text: 'target', visibility: 'public' });
			const targetFromHere = idService.gen();
			await notesRepository.insert({ id: targetFromHere, userId: author.id, userHost: author.host, uri: `${BIG}/notes/${target}`, text: 'target', visibility: 'public' });

			const note = await createNote(alice, { text: 'hello', isMutualOnly: true, replyId: targetFromHere });
			const received = await receiveOnBigServer(remoteAlice);

			// 受け取る側は、返信先の人をいつも宛先に足すので、返信として渡すのは元のノートだけにしている
			expect(received.length).toBe(2);
			for (const id of [...receivers, authorId]) expect(await countVisible(received, id), id).toBe(1);
			expect(received.find(n => n.visibleUserIds.includes(authorId))).toMatchObject({ uri: `${ORIGIN}/notes/${note.id}`, replyId: target });
		});

		test('分けて送ったノートへの返信・リアクション・投票は、元のノートあてとして受け取る', async () => {
			const note = await createNote(alice, { text: 'hello', isMutualOnly: true, poll });
			const copyUri = `${config.url}/notes/${note.id}?audience=1`;
			const base = { '@context': 'https://www.w3.org/ns/activitystreams', actor: remoteA1.uri! };
			const reply = (id: string, data: object) => ({
				...base,
				type: 'Create',
				id: `https://a.example/activities/${id}`,
				object: { type: 'Note', id: `https://a.example/notes/${id}`, attributedTo: remoteA1.uri!, to: [`${config.url}/users/${alice.id}`], inReplyTo: copyUri, ...data },
			});

			await apInboxService.performActivity(remoteA1 as MiRemoteUser, reply('reply', { content: 'reply' }));
			await apInboxService.performActivity(remoteA1 as MiRemoteUser, reply('vote', { name: 'b' }));
			await apInboxService.performActivity(remoteA1 as MiRemoteUser, { ...base, type: 'Like', id: 'https://a.example/likes/1', object: copyUri } as ILike);
			await settle();

			expect((await notesRepository.findOneByOrFail({ uri: 'https://a.example/notes/reply' })).replyId).toBe(note.id);
			expect((await pollsRepository.findOneByOrFail({ noteId: note.id })).votes).toStrictEqual([0, 1]);
			expect((await notesRepository.findOneByOrFail({ id: note.id })).reactions).toStrictEqual({ '❤': 1 });
		});

		test('削除は、宛先だった人の情報が残っていなくても、分けて送ったぜんぶの組に送る', async () => {
			await createBigServerMutuals(RECEIVER_MENTION_LIMIT + 1);
			const note = await createNote(alice, { text: 'hello', isMutualOnly: true });
			expect(deliveriesTo(BIG_INBOX).length).toBe(2);
			deliverMany.mockClear();

			// 宛先の人が1人いなくなって、残りは1組に収まる人数になった
			const gone = (await usersRepository.findBy({ host: 'big.example' }))[0];
			await usersRepository.delete(gone.id);

			await noteDeleteService.delete(alice, note);
			await settle();

			const noteUri = `${config.url}/notes/${note.id}`;
			expect(deliveriesTo(BIG_INBOX).map(d => d.activity.object.id)).toStrictEqual([noteUri, `${noteUri}?audience=1`]);
		});
	});

	describe('リアクション', () => {
		test('「相互のみ」のノートへのリアクションと、その取り消しは、ほかのサーバーに配送しない', async () => {
			const note = await createNote(alice, { text: 'hello', isMutualOnly: true });
			deliverMany.mockClear();
			deliver.mockClear();

			await reactionService.create(bob, note, '👍');
			await settle();
			expect(deliverMany).not.toHaveBeenCalled();

			await reactionService.delete(bob, await notesRepository.findOneByOrFail({ id: note.id }));
			await settle();
			expect(deliverMany).not.toHaveBeenCalled();
			expect(deliver).not.toHaveBeenCalled();
		});

		test('(比較) 指名のノートへのリアクションは、これまで通り宛先の人のサーバーに配送する', async () => {
			const note = await createNote(alice, { text: 'dm', visibility: 'specified', visibleUserIds: [bob.id, remoteA1.id] });
			deliverMany.mockClear();

			await reactionService.create(bob, note, '👍');
			await settle();

			expect(deliveredInboxes()).toStrictEqual(['https://a.example/users/a1/inbox']);
		});
	});

	describe('投票', () => {
		const poll: IPoll = { choices: ['a', 'b'], multiple: false, expiresAt: null };

		test('「相互のみ」のノートの投票の更新は、ノートを届けたサーバーにだけ、同じ宛先の書き方で送る', async () => {
			const note = await createNote(alice, { text: 'poll', isMutualOnly: true, poll });
			deliverMany.mockClear();
			deliver.mockClear();

			await pollService.vote(bob, note, 0);
			await pollService.deliverQuestionUpdate(note.id);
			await settle();

			expect(deliveredInboxes()).toStrictEqual([
				'https://a.example/inbox',
				'https://b.example/users/b1/inbox',
			]);

			const toA = deliveryTo('https://a.example/inbox');
			expect(toA.activity.type).toBe('Update');
			expect([...toA.activity.to].sort()).toStrictEqual([remoteA1.uri, remoteA2.uri].sort());
			expect(toA.activity.object.type).toBe('Question');
			expect([...toA.activity.object.to].sort()).toStrictEqual([remoteA1.uri, remoteA2.uri].sort());

			const toB = deliveryTo('https://b.example/users/b1/inbox');
			expect(toB.activity.to).toStrictEqual([remoteB1.uri]);
			expect(toB.activity.object.to).toStrictEqual([remoteB1.uri]);

			// リレーには送らない
			expect(deliver).not.toHaveBeenCalled();
		});

		test('本文でメンションした人のサーバーにも、投票の更新を送る', async () => {
			const note = await createNote(alice, { text: `@${remoteFollower.username}@${remoteFollower.host} poll`, isMutualOnly: true, poll });
			deliverMany.mockClear();

			await pollService.vote(bob, note, 0);
			await pollService.deliverQuestionUpdate(note.id);
			await settle();

			expect(deliveredInboxes()).toStrictEqual([
				'https://a.example/inbox',
				'https://b.example/users/b1/inbox',
				'https://c.example/inbox',
			]);
			expect(deliveryTo('https://c.example/inbox').activity.object.to).toStrictEqual([remoteFollower.uri]);
		});
	});

	describe('チャンネル', () => {
		async function createChannel(): Promise<MiChannel> {
			const id = idService.gen();
			await channelsRepository.insert({ id, userId: alice.id, name: 'channel' });
			return await channelsRepository.findOneByOrFail({ id });
		}

		test('チャンネルへの投稿は「相互のみ」にしない(公開のノートになる)', async () => {
			const ch = await createChannel();

			const note = await createNote(alice, { text: 'hello', isMutualOnly: true, channelId: ch.id });

			expect(note.channelId).toBe(ch.id);
			expect(note.visibility).toBe('public');
			expect(note.isMutualOnly).toBe(false);
			expect(note.visibleUserIds).toStrictEqual([]);
		});

		test('チャンネルの外のノートへの返信は、channelIdを付けてきても「相互のみ」にする', async () => {
			const ch = await createChannel();
			// (bobには配送の署名に使う鍵を用意していないので、連合なしで投稿させる)
			const target = await createNote(bob, { text: 'outside', visibility: 'public', localOnly: true });

			// 返信は、指定によらず返信先と同じところ(ここではチャンネルの外)に入る
			const note = await createNote(alice, { text: 'reply', isMutualOnly: true, replyId: target.id, channelId: ch.id });

			expect(note.channelId).toBeNull();
			expect(note.visibility).toBe('specified');
			expect(note.isMutualOnly).toBe(true);
			expect([...note.visibleUserIds].sort()).toStrictEqual([bob.id, remoteA1.id, remoteA2.id, remoteB1.id].sort());
		});

		test('チャンネルの中のノートへの返信は「相互のみ」にしない(返信先のチャンネルの、公開のノートになる)', async () => {
			const ch = await createChannel();
			const target = await createNote(bob, { text: 'inside', visibility: 'public', channelId: ch.id });

			const note = await createNote(alice, { text: 'reply', isMutualOnly: true, replyId: target.id });

			expect(note.channelId).toBe(ch.id);
			expect(note.visibility).toBe('public');
			expect(note.isMutualOnly).toBe(false);
			expect(note.visibleUserIds).toStrictEqual([]);
		});
	});

	describe('削除', () => {
		test('ノートを届けたサーバーにだけ送る(フォロワーあて・リレーには送らない)', async () => {
			const note = await createNote(alice, { text: 'hello', isMutualOnly: true });
			// 投稿のあとで、b.example の人がフォローを外した。それでも、ノートを届けたサーバーには削除を伝える
			await followingsRepository.delete({ followerId: remoteB1.id, followeeId: alice.id });
			deliverMany.mockClear();
			deliver.mockClear();

			await noteDeleteService.delete(alice, note);
			await settle();

			// c.example と d.example にはフォロワーがいるが、ノートを届けていないので送らない
			expect(deliveredInboxes()).toStrictEqual([
				'https://a.example/inbox',
				'https://b.example/users/b1/inbox',
			]);

			const toA = deliveryTo('https://a.example/inbox');
			expect(toA.activity.type).toBe('Delete');
			expect(toA.activity.object.id.endsWith(`/notes/${note.id}`)).toBe(true);

			expect(deliver).not.toHaveBeenCalled();
			expect(await notesRepository.findOneBy({ id: note.id })).toBeNull();
		});

		test('本文でメンションした人のサーバーにも送る', async () => {
			const note = await createNote(alice, { text: `@${remoteFollower.username}@${remoteFollower.host} hello`, isMutualOnly: true });
			deliverMany.mockClear();

			await noteDeleteService.delete(alice, note);
			await settle();

			expect(deliveredInboxes()).toStrictEqual([
				'https://a.example/inbox',
				'https://b.example/users/b1/inbox',
				'https://c.example/inbox',
			]);
		});

		test('中身のないRenoteも消せる(連合していないので、取り消しは送らない)', async () => {
			const target = await createNote(alice, { text: 'public', visibility: 'public' });
			const renote = await createNote(alice, { text: null, renoteId: target.id, isMutualOnly: true });
			expect(renote.isMutualOnly).toBe(true);
			deliverMany.mockClear();
			deliver.mockClear();

			await noteDeleteService.delete(alice, renote);
			await settle();

			expect(await notesRepository.findOneBy({ id: renote.id })).toBeNull();
			expect(deliverMany).not.toHaveBeenCalled();
			expect(deliver).not.toHaveBeenCalled();
		});

		test('「相互のみ」ではない指名の、中身のないRenoteも消せる(連合していないので、取り消しは送らない)', async () => {
			const target = await createNote(alice, { text: 'public', visibility: 'public' });
			deliverMany.mockClear();
			deliver.mockClear();

			// ほかのサーバーの人が宛先に入っていても、送らない
			const renote = await createNote(alice, { text: null, renoteId: target.id, visibility: 'specified', visibleUserIds: [bob.id, remoteA1.id] });
			expect(renote.visibility).toBe('specified');
			expect(deliverMany).not.toHaveBeenCalled();
			expect(deliver).not.toHaveBeenCalled();

			await noteDeleteService.delete(alice, renote);
			await settle();

			expect(await notesRepository.findOneBy({ id: renote.id })).toBeNull();
			expect(deliverMany).not.toHaveBeenCalled();
			expect(deliver).not.toHaveBeenCalled();
		});

		test('(比較) 公開の、中身のないRenoteを消したときは、これまで通りフォロワーとリレーに取り消しを送る', async () => {
			const target = await createNote(alice, { text: 'public', visibility: 'public' });
			const renote = await createNote(alice, { text: null, renoteId: target.id, visibility: 'public' });
			deliverMany.mockClear();
			deliver.mockClear();

			await noteDeleteService.delete(alice, renote);
			await settle();

			expect(await notesRepository.findOneBy({ id: renote.id })).toBeNull();
			const toFollowers = deliveries().find(d => d.inboxes.some(([url]) => url === 'https://c.example/inbox'));
			expect(toFollowers?.activity.type).toBe('Undo');
			expect(toFollowers?.activity.object.type).toBe('Announce');
			expect(deliver.mock.calls.map(call => call[2])).toStrictEqual([RELAY_INBOX]);
		});

		test('モデレーターが消したときのログに、宛先の一覧を残さない', async () => {
			const log = vi.spyOn(moderationLogService, 'log').mockResolvedValue();
			const note = await createNote(alice, { text: 'hello', isMutualOnly: true });
			const direct = await createNote(alice, { text: 'dm', visibility: 'specified', visibleUserIds: [bob.id] });

			await noteDeleteService.delete(alice, note, false, dave);
			await noteDeleteService.delete(alice, direct, false, dave);
			await settle();

			expect(log).toHaveBeenCalledTimes(2);
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			const [forMutualOnly, forDirect] = log.mock.calls.map(call => call[2] as any);
			expect(forMutualOnly.noteId).toBe(note.id);
			expect(forMutualOnly.note.text).toBe('hello');
			expect(forMutualOnly.note.isMutualOnly).toBe(true);
			expect(forMutualOnly.note.visibleUserIds).toStrictEqual([]);
			// ふつうの指名のノートは、これまで通り
			expect(forDirect.note.visibleUserIds).toStrictEqual([bob.id]);
		});
	});

	describe('予約投稿', () => {
		/** 「相互のみ」の、予約した時刻になった下書きを作る */
		async function createDueDraft(): Promise<string> {
			const draftId = idService.gen();
			await noteDraftsRepository.insert({
				id: draftId,
				userId: alice.id,
				text: 'scheduled',
				visibility: 'specified',
				isMutualOnly: true,
				visibleUserIds: [],
				pollMultiple: false,
				scheduledAt: new Date(Date.now() - 1000),
				isActuallyScheduled: true,
			});
			return draftId;
		}

		async function postScheduledNote(draftId: string): Promise<void> {
			const processor = new PostScheduledNoteProcessorService(
				noteDraftsRepository,
				noteCreateService,
				app.get<NotificationService>(NotificationService),
				new QueueLoggerService(app.get<LoggerService>(LoggerService)),
			);
			await processor.process({ data: { noteDraftId: draftId } } as Bull.Job<PostScheduledNoteJobData>);
			await settle();
		}

		test('予約した時刻に相互フォローの人が宛先になる(下書きを保存したときの相互フォローの人ではない)', async () => {
			// 下書きを保存した時点で相互フォローなのは、bob・a1・a2・b1
			const draftId = await createDueDraft();
			// 予約した時刻までの間に、b1との相互フォローが外れて、daveと相互フォローになった
			await followingsRepository.delete({ followerId: remoteB1.id, followeeId: alice.id });
			await follow(alice, dave);

			await postScheduledNote(draftId);

			const note = await notesRepository.findOneByOrFail({ userId: alice.id });
			expect(note.text).toBe('scheduled');
			expect(note.visibility).toBe('specified');
			expect(note.isMutualOnly).toBe(true);
			expect([...note.visibleUserIds].sort()).toStrictEqual([bob.id, dave.id, remoteA1.id, remoteA2.id].sort());
			expect(note.mentions).toStrictEqual([]);
			// 投稿できたら、下書きは消える
			expect(await noteDraftsRepository.findOneBy({ id: draftId })).toBeNull();

			// 届け先も、予約した時刻の相互フォローの人のサーバーだけ
			expect(deliveredInboxes()).toStrictEqual(['https://a.example/inbox']);
		});

		test('予約した時刻に相互フォローの人が多すぎたら、投稿しないで下書きを残し、投稿できなかったことを知らせる', async () => {
			const createNotification = vi.spyOn(app.get<NotificationService>(NotificationService), 'createNotification').mockImplementation(() => undefined as never);
			const draftId = await createDueDraft();
			await createMutuals(MUTUAL_ONLY_MAX_RECIPIENTS + 1 - 4);

			await postScheduledNote(draftId);

			expect(await notesRepository.countBy({ userId: alice.id })).toBe(0);
			expect(await noteDraftsRepository.findOneBy({ id: draftId })).not.toBeNull();
			expect(createNotification.mock.calls).toStrictEqual([[alice.id, 'scheduledNotePostFailed', { noteDraftId: draftId }]]);
		});
	});
});
