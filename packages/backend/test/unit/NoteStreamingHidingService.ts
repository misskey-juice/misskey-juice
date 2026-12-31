/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';

import { CoreModule } from '@/core/CoreModule.js';
import { GlobalModule } from '@/GlobalModule.js';
import { NoteEntityService } from '@/core/entities/NoteEntityService.js';
import { IdService } from '@/core/IdService.js';
import { NoteStreamingHidingService } from '@/server/api/stream/NoteStreamingHidingService.js';
import { DI } from '@/di-symbols.js';
import type {
	EmojisRepository,
	FollowingsRepository,
	MiMeta,
	MiNote,
	MiUser,
	NotesRepository,
	UserProfilesRepository,
	UsersRepository,
} from '@/models/_.js';

// JUICE: 内容を隠して渡すノートに、本文のほかの、内容に当たる情報(メンションした人・指名の宛先の人、ハッシュタグ、
// 本文の絵文字、リアクションした人)を入れない
describe('NoteStreamingHidingService', () => {
	let app: TestingModule;
	let noteEntityService: NoteEntityService;
	let noteStreamingHidingService: NoteStreamingHidingService;
	let idService: IdService;
	let usersRepository: UsersRepository;
	let userProfilesRepository: UserProfilesRepository;
	let followingsRepository: FollowingsRepository;
	let notesRepository: NotesRepository;
	let emojisRepository: EmojisRepository;

	let alice: MiUser;
	let bob: MiUser;
	let carol: MiUser;

	async function createUser(username: string, host: string | null = null): Promise<MiUser> {
		const id = idService.gen();
		await usersRepository.insert({ id, username, usernameLower: username.toLowerCase(), host });
		await userProfilesRepository.insert({ userId: id });
		return await usersRepository.findOneByOrFail({ id });
	}

	async function createNote(user: MiUser, data: Partial<MiNote>): Promise<MiNote> {
		const id = idService.gen();
		await notesRepository.insert({
			id,
			userId: user.id,
			userHost: user.host,
			visibility: 'public',
			text: 'text',
			...data,
		});
		return await notesRepository.findOneByOrFail({ id });
	}

	/** ストリーミングに流すときと同じ形にする */
	function packForStream(note: MiNote) {
		return noteEntityService.pack(note, null, { skipHide: true, withReactionAndUserPairCache: true });
	}

	beforeAll(async () => {
		app = await Test.createTestingModule({
			imports: [GlobalModule, CoreModule],
		}).compile();
		await app.init();
		app.enableShutdownHooks();

		noteEntityService = app.get<NoteEntityService>(NoteEntityService);
		idService = app.get<IdService>(IdService);
		usersRepository = app.get<UsersRepository>(DI.usersRepository);
		userProfilesRepository = app.get<UserProfilesRepository>(DI.userProfilesRepository);
		followingsRepository = app.get<FollowingsRepository>(DI.followingsRepository);
		notesRepository = app.get<NotesRepository>(DI.notesRepository);
		emojisRepository = app.get<EmojisRepository>(DI.emojisRepository);
		noteStreamingHidingService = new NoteStreamingHidingService(app.get<MiMeta>(DI.meta), noteEntityService);
	});

	afterAll(async () => {
		await app.close();
	});

	beforeEach(async () => {
		alice = await createUser('alice');
		bob = await createUser('bob');
		carol = await createUser('carol');
	});

	afterEach(async () => {
		await notesRepository.deleteAll();
		await emojisRepository.deleteAll();
		await followingsRepository.deleteAll();
		await userProfilesRepository.deleteAll();
		await usersRepository.deleteAll();
	});

	test('内容を隠して渡す返信先には入れない', async () => {
		// aliceがbobだけに宛てたノートに、bobがリアクションしている(指名のノートでは、宛先の人もメンションに入る)
		const parent = await createNote(alice, {
			visibility: 'specified',
			visibleUserIds: [bob.id],
			mentions: [bob.id],
			tags: ['secret_tag'],
			text: 'secret #secret_tag',
			reactions: { '👍': 1 },
			reactionAndUserPairCache: [`${bob.id}/👍`],
		});
		// bobが、carolも宛先に入れて返信した
		const reply = await createNote(bob, {
			visibility: 'specified',
			visibleUserIds: [alice.id, carol.id],
			text: 'reply',
			replyId: parent.id,
			replyUserId: alice.id,
		});

		const packed = await packForStream(reply);
		// 流す前のノートには入っている
		const original = { mentions: [bob.id], tags: ['secret_tag'], reactionAndUserPairCache: [`${bob.id}/👍`] };
		expect(packed.reply).toMatchObject(original);

		// 返信先を見られないcarolには、返信先の内容を隠して渡す
		const forCarol = await noteStreamingHidingService.filter(packed, carol.id);
		expect(forCarol?.text).toBe('reply');
		expect(forCarol?.reply?.isHidden).toBe(true);
		expect(forCarol?.reply?.text).toBeNull();
		// 名前(キー)ごとではなく、渡すもの全体に、宛先の人のIDもハッシュタグも出てこないことを見る
		expect(JSON.stringify(forCarol?.reply)).not.toContain(bob.id);
		expect(JSON.stringify(forCarol?.reply)).not.toContain('secret');

		// 返信先を見られるaliceには、これまで通り渡す
		const forAlice = await noteStreamingHidingService.filter(packed, alice.id);
		expect(forAlice?.reply).toMatchObject({ text: 'secret #secret_tag', ...original });

		// 流す前のノートは書き換えない(ほかの人に渡すときにも使う)
		expect(packed.reply).toMatchObject(original);
	});

	test('内容を隠して渡す引用元にも入れない', async () => {
		// ほかのサーバーのdaveのフォロワー限定のノートに、フォロワーのbobがリアクションしている
		const dave = await createUser('dave', 'remote.example');
		await emojisRepository.insert({
			id: idService.gen(),
			name: 'secret_emoji',
			host: 'remote.example',
			originalUrl: 'https://remote.example/secret_emoji.png',
			publicUrl: 'https://remote.example/secret_emoji.png',
		});
		await followingsRepository.insert({ id: idService.gen(), followerId: bob.id, followeeId: dave.id });
		const quoted = await createNote(dave, {
			visibility: 'followers',
			text: 'followers only :secret_emoji:',
			emojis: ['secret_emoji'],
			reactions: { '👍': 1 },
			reactionAndUserPairCache: [`${bob.id}/👍`],
		});
		// bobがそれを引用した
		const quote = await createNote(bob, {
			visibility: 'followers',
			text: 'quote',
			renoteId: quoted.id,
			renoteUserId: dave.id,
		});
		// carolはbobだけをフォローしている
		await followingsRepository.insert({ id: idService.gen(), followerId: carol.id, followeeId: bob.id });

		const packed = await packForStream(quote);
		expect(packed.renote?.reactionAndUserPairCache).toStrictEqual([`${bob.id}/👍`]);
		expect(Object.keys(packed.renote?.emojis ?? {})).toStrictEqual(['secret_emoji']);

		const forCarol = await noteStreamingHidingService.filter(packed, carol.id);
		expect(forCarol?.text).toBe('quote');
		expect(forCarol?.renote?.isHidden).toBe(true);
		expect(JSON.stringify(forCarol?.renote)).not.toContain(bob.id);
		expect(JSON.stringify(forCarol?.renote)).not.toContain('secret');
	});

	test('内容を隠すノートは、ストリーミング以外でも同じ', async () => {
		const parent = await createNote(alice, {
			visibility: 'specified',
			visibleUserIds: [bob.id],
			mentions: [bob.id],
			text: 'secret',
			reactions: { '👍': 1 },
			reactionAndUserPairCache: [`${bob.id}/👍`],
		});
		const reply = await createNote(bob, {
			visibility: 'specified',
			visibleUserIds: [alice.id, carol.id],
			text: 'reply',
			replyId: parent.id,
			replyUserId: alice.id,
		});

		const forCarol = await noteEntityService.pack(reply, carol, { detail: true, withReactionAndUserPairCache: true });
		expect(forCarol.reply?.isHidden).toBe(true);
		expect(JSON.stringify(forCarol.reply)).not.toContain(bob.id);

		const forAlice = await noteEntityService.pack(reply, alice, { detail: true, withReactionAndUserPairCache: true });
		expect(forAlice.reply).toMatchObject({ text: 'secret', mentions: [bob.id], reactionAndUserPairCache: [`${bob.id}/👍`] });
	});
});
