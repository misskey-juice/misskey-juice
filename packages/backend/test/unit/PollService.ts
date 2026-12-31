/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { setTimeout } from 'node:timers/promises';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import type { MockInstance } from 'vitest';

import { CoreModule } from '@/core/CoreModule.js';
import { GlobalModule } from '@/GlobalModule.js';
import { NoteCreateService } from '@/core/NoteCreateService.js';
import { PollService } from '@/core/PollService.js';
import { QueueService } from '@/core/QueueService.js';
import { IdService } from '@/core/IdService.js';
import { DI } from '@/di-symbols.js';
import { allSettled } from '@/misc/promise-tracker.js';
import { genRsaKeyPair } from '@/misc/gen-key-pair.js';
import type { IPoll } from '@/models/Poll.js';
import type {
	FollowingsRepository,
	MiNote,
	MiUser,
	NotesRepository,
	RelaysRepository,
	UserKeypairsRepository,
	UserProfilesRepository,
	UsersRepository,
} from '@/models/_.js';

const PUBLIC = 'https://www.w3.org/ns/activitystreams#Public';
const RELAY_INBOX = 'https://relay.example/inbox';

// JUICE: 投票の更新(Update)の配送
describe('PollService', () => {
	let app: TestingModule;
	let noteCreateService: NoteCreateService;
	let pollService: PollService;
	let queueService: QueueService;
	let idService: IdService;
	let usersRepository: UsersRepository;
	let userProfilesRepository: UserProfilesRepository;
	let userKeypairsRepository: UserKeypairsRepository;
	let followingsRepository: FollowingsRepository;
	let notesRepository: NotesRepository;
	let relaysRepository: RelaysRepository;

	let deliverMany: MockInstance<QueueService['deliverMany']>;
	let deliver: MockInstance<QueueService['deliver']>;

	/** 投稿する人 */
	let alice: MiUser;
	/** このサーバーの人 */
	let bob: MiUser;
	/** ほかのサーバーの、aliceのフォロワー */
	let remoteFollower1: MiUser;
	let remoteFollower2: MiUser;
	/** ほかのサーバーの、aliceをフォローしていない人 */
	let remoteStranger: MiUser;

	const poll: IPoll = { choices: ['a', 'b'], multiple: false, expiresAt: null };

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

	function createRemoteUser(host: string, username: string): Promise<MiUser> {
		return createUser({
			username,
			host,
			uri: `https://${host}/users/${username}`,
			inbox: `https://${host}/users/${username}/inbox`,
			sharedInbox: `https://${host}/inbox`,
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

	/** 待たずに始まった処理(配送・通知など)が終わるのを待つ */
	async function settle(): Promise<void> {
		await setTimeout(300);
		await allSettled();
	}

	async function createPollNote(visibility: string, visibleUserIds: MiUser['id'][] = []): Promise<MiNote> {
		const note = await noteCreateService.fetchAndCreate(alice, {
			createdAt: new Date(),
			replyId: null,
			renoteId: null,
			fileIds: [],
			text: 'poll',
			cw: null,
			visibility,
			visibleUserIds,
			channelId: null,
			localOnly: false,
			isAIGenerated: false,
			hideFromMediaTimeline: false,
			isNovel: false,
			reactionAcceptance: null,
			poll,
		});
		await settle();
		// ここから先は、投票の更新の配送だけを見る
		deliverMany.mockClear();
		deliver.mockClear();
		return await notesRepository.findOneByOrFail({ id: note.id });
	}

	async function voteAndDeliverUpdate(note: MiNote): Promise<void> {
		await pollService.vote(bob, note, 0);
		await pollService.deliverQuestionUpdate(note.id);
		await settle();
	}

	// 投稿したときの配送(Create)は待たずに行われ、遅れて来ることがあるので、投票の更新(Update)だけを数える

	/** フォロワー・宛先の人のサーバーへ配送しようとした、投票の更新 */
	function deliveries() {
		return deliverMany.mock.calls.filter(([, content]) => content?.type === 'Update').map(([, content, inboxes]) => ({
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			activity: content as any,
			inboxes: [...inboxes.keys()],
		}));
	}

	function deliveredInboxes(): string[] {
		return deliveries().flatMap(d => d.inboxes).sort();
	}

	/** リレーへ配送しようとした、投票の更新 */
	function relayedInboxes(): string[] {
		return deliver.mock.calls.filter(([, content]) => content?.type === 'Update').map(call => call[2]).filter((inbox): inbox is string => inbox != null);
	}

	beforeAll(async () => {
		app = await Test.createTestingModule({
			imports: [GlobalModule, CoreModule],
		}).compile();
		await app.init();
		app.enableShutdownHooks();

		noteCreateService = app.get<NoteCreateService>(NoteCreateService);
		pollService = app.get<PollService>(PollService);
		queueService = app.get<QueueService>(QueueService);
		idService = app.get<IdService>(IdService);
		usersRepository = app.get<UsersRepository>(DI.usersRepository);
		userProfilesRepository = app.get<UserProfilesRepository>(DI.userProfilesRepository);
		userKeypairsRepository = app.get<UserKeypairsRepository>(DI.userKeypairsRepository);
		followingsRepository = app.get<FollowingsRepository>(DI.followingsRepository);
		notesRepository = app.get<NotesRepository>(DI.notesRepository);
		relaysRepository = app.get<RelaysRepository>(DI.relaysRepository);

		// 承認済みのリレーを1つ置いておく(リレーの一覧はキャッシュされるので、最初の投稿より前に入れる)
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

		alice = await createUser({ username: 'alice' });
		bob = await createUser({ username: 'bob' });
		remoteFollower1 = await createRemoteUser('a.example', 'a1');
		remoteFollower2 = await createRemoteUser('b.example', 'b1');
		remoteStranger = await createRemoteUser('c.example', 'c1');

		// リレーへ配送するときの署名に使う
		const keypair = await genRsaKeyPair();
		await userKeypairsRepository.insert({ userId: alice.id, publicKey: keypair.publicKey, privateKey: keypair.privateKey });

		await follow(bob, alice);
		await follow(remoteFollower1, alice);
		await follow(remoteFollower2, alice);
	});

	afterEach(async () => {
		await settle();
		await notesRepository.deleteAll();
		await followingsRepository.deleteAll();
		await userKeypairsRepository.deleteAll();
		await userProfilesRepository.deleteAll();
		await usersRepository.deleteAll();
		vi.restoreAllMocks();
	});

	describe('deliverQuestionUpdate', () => {
		test('公開のノートは、フォロワーとリレーに送る', async () => {
			const note = await createPollNote('public');

			await voteAndDeliverUpdate(note);

			await vi.waitFor(() => expect(deliveredInboxes()).toStrictEqual(['https://a.example/inbox', 'https://b.example/inbox']));
			await vi.waitFor(() => expect(relayedInboxes()).toStrictEqual([RELAY_INBOX]));

			const { activity } = deliveries()[0];
			expect(activity.type).toBe('Update');
			expect(activity.to).toStrictEqual([PUBLIC]);
			expect(activity.object.type).toBe('Question');
			expect(activity.object.oneOf.map((choice: { replies: { totalItems: number } }) => choice.replies.totalItems)).toStrictEqual([1, 0]);
		});

		test('ホームのノートは、フォロワーに送る。リレーには送らない', async () => {
			const note = await createPollNote('home');

			await voteAndDeliverUpdate(note);

			await vi.waitFor(() => expect(deliveredInboxes()).toStrictEqual(['https://a.example/inbox', 'https://b.example/inbox']));
			expect(relayedInboxes()).toStrictEqual([]);
		});

		test('フォロワー限定のノートは、フォロワーにだけ送る。リレーには送らない', async () => {
			const note = await createPollNote('followers');

			await voteAndDeliverUpdate(note);

			await vi.waitFor(() => expect(deliveredInboxes()).toStrictEqual(['https://a.example/inbox', 'https://b.example/inbox']));
			expect(relayedInboxes()).toStrictEqual([]);

			// 宛先は、ノートと同じ(フォロワーあて)
			const { activity } = deliveries()[0];
			expect(activity.to).toStrictEqual(activity.object.to);
			expect(activity.to.length).toBe(1);
			expect(activity.to[0].endsWith('/followers')).toBe(true);
			expect([...activity.to, ...(activity.cc ?? [])]).not.toContain(PUBLIC);
		});

		test('指名のノートは、宛先の人にだけ送る。ほかのフォロワーやリレーには送らない', async () => {
			const note = await createPollNote('specified', [bob.id, remoteFollower1.id, remoteStranger.id]);

			await voteAndDeliverUpdate(note);

			expect(deliveredInboxes()).toStrictEqual([
				'https://a.example/users/a1/inbox',
				'https://c.example/users/c1/inbox',
			]);
			expect(relayedInboxes()).toStrictEqual([]);

			// 宛先は、ノートと同じ(宛先の人あて)
			const { activity } = deliveries()[0];
			expect([...activity.to].sort()).toStrictEqual([remoteFollower1.uri, remoteStranger.uri].sort());
			expect(activity.to).toStrictEqual(activity.object.to);
			expect([...activity.to, ...(activity.cc ?? [])]).not.toContain(PUBLIC);
		});

		test('宛先がこのサーバーの人だけの指名のノートは、どこにも送らない', async () => {
			const note = await createPollNote('specified', [bob.id]);

			await voteAndDeliverUpdate(note);

			expect(deliveredInboxes()).toStrictEqual([]);
			expect(relayedInboxes()).toStrictEqual([]);
		});

		test('連合なしのノートは、どこにも送らない', async () => {
			const created = await noteCreateService.fetchAndCreate(alice, {
				createdAt: new Date(),
				replyId: null,
				renoteId: null,
				fileIds: [],
				text: 'poll',
				cw: null,
				visibility: 'public',
				visibleUserIds: [],
				channelId: null,
				localOnly: true,
				isAIGenerated: false,
				hideFromMediaTimeline: false,
				isNovel: false,
				reactionAcceptance: null,
				poll,
			});
			await settle();
			deliverMany.mockClear();
			deliver.mockClear();

			await voteAndDeliverUpdate(await notesRepository.findOneByOrFail({ id: created.id }));

			expect(deliverMany).not.toHaveBeenCalled();
			expect(relayedInboxes()).toStrictEqual([]);
		});
	});
});
