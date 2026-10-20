/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

process.env.NODE_ENV = 'test';

import * as assert from 'assert';
import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { describe, beforeAll, beforeEach, test, vi } from 'vitest';
import { Test } from '@nestjs/testing';

import { MockResolver } from '../misc/mock-resolver.js';
import type { IActor, IApDocument, ICollection, IObject, IPost } from '@/core/activitypub/type.js';
import type { MiRemoteUser } from '@/models/User.js';
import type { MiDriveFile } from '@/models/DriveFile.js';
import { ApImageService } from '@/core/activitypub/models/ApImageService.js';
import { ApNoteService } from '@/core/activitypub/models/ApNoteService.js';
import { ApPersonService } from '@/core/activitypub/models/ApPersonService.js';
import { ApRendererService } from '@/core/activitypub/ApRendererService.js';
import { JsonLdService } from '@/core/activitypub/JsonLdService.js';
import { CONTEXT, JUICE_NAMESPACE, LEGACY_JUICE_NAMESPACES, normalizeLegacyJuiceProperties } from '@/core/activitypub/misc/contexts.js';
import { GlobalModule } from '@/GlobalModule.js';
import { CoreModule } from '@/core/CoreModule.js';
import { FederatedInstanceService } from '@/core/FederatedInstanceService.js';
import { LoggerService } from '@/core/LoggerService.js';
import { MiMeta, MiNote, NotesRepository, PollsRepository, UserProfilesRepository } from '@/models/_.js';
import { DI } from '@/di-symbols.js';
import { secureRndstr } from '@/misc/secure-rndstr.js';
import { DownloadService } from '@/core/DownloadService.js';
import { genAidx } from '@/misc/id/aidx.js';

const _filename = fileURLToPath(import.meta.url);
const _dirname = dirname(_filename);

const host = 'https://host1.test';

type NonTransientIActor = IActor & { id: string };
type NonTransientIPost = IPost & { id: string };

function createRandomActor({ actorHost = host } = {}): NonTransientIActor {
	const preferredUsername = secureRndstr(8);
	const actorId = `${actorHost}/users/${preferredUsername.toLowerCase()}`;

	return {
		'@context': 'https://www.w3.org/ns/activitystreams',
		id: actorId,
		type: 'Person',
		preferredUsername,
		inbox: `${actorId}/inbox`,
		outbox: `${actorId}/outbox`,
	};
}

function createRandomNote(actor: NonTransientIActor): NonTransientIPost {
	const id = secureRndstr(8);
	const noteId = `${new URL(actor.id).origin}/notes/${id}`;

	return {
		id: noteId,
		type: 'Note',
		attributedTo: actor.id,
		content: 'test test foo',
	};
}

function createRandomNotes(actor: NonTransientIActor, length: number): NonTransientIPost[] {
	return new Array(length).fill(null).map(() => createRandomNote(actor));
}

function createRandomFeaturedCollection(actor: NonTransientIActor, length: number): ICollection {
	const items = createRandomNotes(actor, length);

	return {
		'@context': 'https://www.w3.org/ns/activitystreams',
		type: 'Collection',
		id: actor.outbox as string,
		totalItems: items.length,
		items,
	};
}

async function createRandomRemoteUser(
	resolver: MockResolver,
	personService: ApPersonService,
): Promise<MiRemoteUser> {
	const actor = createRandomActor();
	resolver.register(actor.id, actor);

	return await personService.createPerson(actor.id, resolver);
}

describe('ActivityPub', () => {
	let userProfilesRepository: UserProfilesRepository;
	let notesRepository: NotesRepository;
	let pollsRepository: PollsRepository;
	let imageService: ApImageService;
	let noteService: ApNoteService;
	let personService: ApPersonService;
	let rendererService: ApRendererService;
	let jsonLdService: JsonLdService;
	let resolver: MockResolver;

	const metaInitial = {
		cacheRemoteFiles: true,
		cacheRemoteSensitiveFiles: true,
		enableFanoutTimeline: true,
		enableFanoutTimelineDbFallback: true,
		perUserHomeTimelineCacheMax: 100,
		perLocalUserUserTimelineCacheMax: 100,
		perRemoteUserUserTimelineCacheMax: 100,
		blockedHosts: [] as string[],
		sensitiveWords: [] as string[],
		prohibitedWords: [] as string[],
	} as MiMeta;
	const meta = { ...metaInitial };

	function updateMeta(newMeta: Partial<MiMeta>): void {
		for (const key in meta) {
			delete (meta as any)[key];
		}
		Object.assign(meta, newMeta);
	}

	beforeAll(async () => {
		const app = await Test.createTestingModule({
			imports: [GlobalModule, CoreModule],
		})
			.overrideProvider(DownloadService).useValue({
				async downloadUrl(url: string, path: string): Promise<{ filename: string }> {
					if (url.endsWith('.png')) {
						fs.copyFileSync(
							_dirname + '/../resources/hw.png',
							path,
						);
					}
					return {
						filename: 'dummy.tmp',
					};
				},
			})
			.overrideProvider(DI.meta).useFactory({ factory: () => meta })
			.compile();

		await app.init();
		app.enableShutdownHooks();

		userProfilesRepository = app.get(DI.userProfilesRepository);
		notesRepository = app.get(DI.notesRepository);
		pollsRepository = app.get(DI.pollsRepository);

		noteService = app.get<ApNoteService>(ApNoteService);
		personService = app.get<ApPersonService>(ApPersonService);
		rendererService = app.get<ApRendererService>(ApRendererService);
		imageService = app.get<ApImageService>(ApImageService);
		jsonLdService = app.get<JsonLdService>(JsonLdService);
		resolver = new MockResolver(await app.resolve<LoggerService>(LoggerService));

		// Prevent ApPersonService from fetching instance, as it causes Jest import-after-test error
		const federatedInstanceService = app.get<FederatedInstanceService>(FederatedInstanceService);
		vi.spyOn(federatedInstanceService, 'fetch').mockImplementation(() => new Promise(() => { }));
	});

	beforeEach(() => {
		resolver.clear();
	});

	describe('Parse minimum object', () => {
		const actor = createRandomActor();

		const post = {
			'@context': 'https://www.w3.org/ns/activitystreams',
			id: `${host}/users/${secureRndstr(8)}`,
			type: 'Note',
			attributedTo: actor.id,
			to: 'https://www.w3.org/ns/activitystreams#Public',
			content: 'あ',
		};

		test('Minimum Actor', async () => {
			resolver.register(actor.id, actor);

			const user = await personService.createPerson(actor.id, resolver);

			assert.deepStrictEqual(user.uri, actor.id);
			assert.deepStrictEqual(user.username, actor.preferredUsername);
			assert.deepStrictEqual(user.inbox, actor.inbox);
		});

		test('Minimum Note', async () => {
			resolver.register(actor.id, actor);
			resolver.register(post.id, post);

			const note = await noteService.createNote(post.id, undefined, resolver, true);

			assert.deepStrictEqual(note?.uri, post.id);
			assert.deepStrictEqual(note.visibility, 'public');
			assert.deepStrictEqual(note.text, post.content);
		});
	});

	// JUICE: Mastodon・Fedibird等で編集された投稿(Update)の受け取り
	describe('Note edit via Update (JUICE)', () => {
		async function setup(extra: Record<string, unknown> = {}) {
			const actor = createRandomActor();
			const post = {
				'@context': 'https://www.w3.org/ns/activitystreams',
				id: `${host}/notes/${secureRndstr(8)}`,
				type: 'Note',
				attributedTo: actor.id,
				to: 'https://www.w3.org/ns/activitystreams#Public',
				content: 'before',
				...extra,
			};
			resolver.register(actor.id, actor);
			resolver.register(post.id, post);
			const note = await noteService.createNote(post.id, undefined, resolver, true);
			const user = await personService.fetchPerson(actor.id) as MiRemoteUser;
			return { actor, post, note: note!, user };
		}

		test('編集日時付きのUpdateで、本文・CW・編集日時が差し替わる', async () => {
			const { post, note, user } = await setup();
			const updated = new Date(Date.now() - 1000).toISOString();
			const result = await noteService.updateNote({ ...post, content: 'after', summary: 'cw', updated }, user, resolver);
			assert.strictEqual(result, 'ok: Note updated');
			const after = await notesRepository.findOneByOrFail({ id: note.id });
			assert.strictEqual(after.text, 'after');
			assert.strictEqual(after.cw, 'cw');
			assert.strictEqual(after.updatedAt?.toISOString(), updated);
			// 公開範囲は変わらない
			assert.strictEqual(after.visibility, note.visibility);
		});

		test('遅れて届いた古い編集では戻さない', async () => {
			const { post, note, user } = await setup();
			const newer = new Date(Date.now() - 1000).toISOString();
			const older = new Date(Date.now() - 5000).toISOString();
			await noteService.updateNote({ ...post, content: 'newer', updated: newer }, user, resolver);
			const result = await noteService.updateNote({ ...post, content: 'older', updated: older }, user, resolver);
			assert.strictEqual(result, 'skip: older or same edit');
			assert.strictEqual((await notesRepository.findOneByOrFail({ id: note.id })).text, 'newer');
		});

		test('編集日時の無いUpdateは編集として扱わない', async () => {
			const { post, note, user } = await setup();
			const result = await noteService.updateNote({ ...post, content: 'after' }, user, resolver);
			assert.strictEqual(result, 'skip: not an edit (no updated)');
			const after = await notesRepository.findOneByOrFail({ id: note.id });
			assert.strictEqual(after.text, 'before');
			assert.strictEqual(after.updatedAt, null);
		});

		test('投稿者以外からのUpdate・知らない投稿のUpdateは反映しない', async () => {
			const { post, note } = await setup();
			const other = createRandomActor();
			resolver.register(other.id, other);
			const otherUser = await personService.createPerson(other.id, resolver) as MiRemoteUser;
			const updated = new Date(Date.now() - 1000).toISOString();
			assert.strictEqual(await noteService.updateNote({ ...post, content: 'hijacked', updated }, otherUser, resolver), 'skip: actor is not the author');
			assert.strictEqual((await notesRepository.findOneByOrFail({ id: note.id })).text, 'before');

			const unknown = { ...post, id: `${host}/notes/${secureRndstr(8)}`, content: 'new', updated };
			const { user } = await setup();
			assert.strictEqual(await noteService.updateNote(unknown, user, resolver), 'skip: note not found');
			assert.strictEqual(await notesRepository.countBy({ uri: unknown.id }), 0);
		});

		test('センシティブワードを含む編集は、公開をホームに下げる', async () => {
			const { post, note, user } = await setup();
			assert.strictEqual(note.visibility, 'public');
			updateMeta({ ...metaInitial, sensitiveWords: ['sensitive'] });
			try {
				const updated = new Date(Date.now() - 1000).toISOString();
				assert.strictEqual(await noteService.updateNote({ ...post, content: 'now sensitive', updated }, user, resolver), 'ok: Note updated');
				assert.strictEqual((await notesRepository.findOneByOrFail({ id: note.id })).visibility, 'home');
			} finally {
				updateMeta({ ...metaInitial });
			}
		});

		test('ハッシュタグは作成時と同じく、長すぎるものを除いて32個までにする', async () => {
			const { post, note, user } = await setup();
			const tag = [
				{ type: 'Hashtag', name: `#${'a'.repeat(129)}` },
				...Array.from({ length: 40 }, (_, i) => ({ type: 'Hashtag', name: `#tag${i}` })),
			];
			const updated = new Date(Date.now() - 1000).toISOString();
			assert.strictEqual(await noteService.updateNote({ ...post, content: 'tags', tag, updated }, user, resolver), 'ok: Note updated');
			const after = await notesRepository.findOneByOrFail({ id: note.id });
			assert.strictEqual(after.tags.length, 32);
			assert.ok(after.tags.every(t => t.length <= 128));
		});

		test('普通のリノートは編集できない', async () => {
			const { post: target } = await setup();
			const { post, note, user } = await setup();
			const targetNote = await notesRepository.findOneByOrFail({ uri: target.id });
			// 受け取ったリノート(Announce)と同じ形にする
			await notesRepository.update(note.id, { renoteId: targetNote.id, text: null });
			const updated = new Date(Date.now() - 1000).toISOString();
			assert.strictEqual(await noteService.updateNote({ ...post, content: 'now a quote', updated }, user, resolver), 'skip: pure renote cannot be edited');
			assert.strictEqual((await notesRepository.findOneByOrFail({ id: note.id })).text, null);
		});

		test('アンケートの選択肢が変わったら、選択肢と票を差し替える', async () => {
			const { post, note, user } = await setup({
				type: 'Question',
				oneOf: [
					{ type: 'Note', name: 'A', replies: { type: 'Collection', totalItems: 3 } },
					{ type: 'Note', name: 'B', replies: { type: 'Collection', totalItems: 1 } },
				],
			});
			const updated = new Date(Date.now() - 1000).toISOString();
			const result = await noteService.updateNote({
				...post,
				content: 'changed poll',
				oneOf: [
					{ type: 'Note', name: 'X', replies: { type: 'Collection', totalItems: 0 } },
					{ type: 'Note', name: 'Y', replies: { type: 'Collection', totalItems: 0 } },
					{ type: 'Note', name: 'Z', replies: { type: 'Collection', totalItems: 0 } },
				],
				updated,
			} as IObject, user, resolver);
			assert.strictEqual(result, 'ok: Note updated');
			const poll = await pollsRepository.findOneByOrFail({ noteId: note.id });
			assert.deepStrictEqual(poll.choices, ['X', 'Y', 'Z']);
			assert.deepStrictEqual(poll.votes, [0, 0, 0]);
		});
	});

	describe('AI generated flag (JUICE)', () => {
		test('_juice_isAIGenerated: true が isAIGenerated に反映される', async () => {
			const actor = createRandomActor();
			const post = {
				'@context': 'https://www.w3.org/ns/activitystreams',
				id: `${host}/notes/${secureRndstr(8)}`,
				type: 'Note',
				attributedTo: actor.id,
				to: 'https://www.w3.org/ns/activitystreams#Public',
				content: 'AI generated note',
				_juice_isAIGenerated: true,
			};

			resolver.register(actor.id, actor);
			resolver.register(post.id, post);

			const note = await noteService.createNote(post.id, undefined, resolver, true);

			assert.strictEqual(note?.isAIGenerated, true);
		});

		test('_juice_isAIGenerated 未指定の場合は isAIGenerated が false になる', async () => {
			const actor = createRandomActor();
			const post = {
				'@context': 'https://www.w3.org/ns/activitystreams',
				id: `${host}/notes/${secureRndstr(8)}`,
				type: 'Note',
				attributedTo: actor.id,
				to: 'https://www.w3.org/ns/activitystreams#Public',
				content: 'normal note',
			};

			resolver.register(actor.id, actor);
			resolver.register(post.id, post);

			const note = await noteService.createNote(post.id, undefined, resolver, true);

			assert.strictEqual(note?.isAIGenerated, false);
		});
	});

	// JUICE: Mastodon/Akkomaが実際に送ってくるcontentMapの形("a sub key named after the
	// language's ISO 639-1 code"、Akkoma AP拡張ドキュメントより)を模したペイロードで、
	// ApNoteService側のcontentMap→note.lang抽出が実際に動作することを確認する
	describe('Language tag from contentMap (Mastodon/Akkoma compat, JUICE)', () => {
		test('Mastodon/Akkoma形式のcontentMap(リージョン無しのISO 639-1コード)からnote.langが取れる', async () => {
			const actor = createRandomActor();
			const post = {
				'@context': 'https://www.w3.org/ns/activitystreams',
				id: `${host}/notes/${secureRndstr(8)}`,
				type: 'Note',
				attributedTo: actor.id,
				to: 'https://www.w3.org/ns/activitystreams#Public',
				content: 'Look at that!',
				contentMap: { en: 'Look at that!' },
			};

			resolver.register(actor.id, actor);
			resolver.register(post.id, post);

			const note = await noteService.createNote(post.id, undefined, resolver, true);

			assert.strictEqual(note?.lang, 'en');
		});

		test('リージョン付き(zh-CN等)のcontentMapキーもそのままnote.langへ渡る', async () => {
			const actor = createRandomActor();
			const post = {
				'@context': 'https://www.w3.org/ns/activitystreams',
				id: `${host}/notes/${secureRndstr(8)}`,
				type: 'Note',
				attributedTo: actor.id,
				to: 'https://www.w3.org/ns/activitystreams#Public',
				content: '你好',
				contentMap: { 'zh-CN': '你好' },
			};

			resolver.register(actor.id, actor);
			resolver.register(post.id, post);

			const note = await noteService.createNote(post.id, undefined, resolver, true);

			assert.strictEqual(note?.lang, 'zh-CN');
		});

		test('contentMapが無ければnote.langはnullになる', async () => {
			const actor = createRandomActor();
			const post = {
				'@context': 'https://www.w3.org/ns/activitystreams',
				id: `${host}/notes/${secureRndstr(8)}`,
				type: 'Note',
				attributedTo: actor.id,
				to: 'https://www.w3.org/ns/activitystreams#Public',
				content: 'no language tag',
			};

			resolver.register(actor.id, actor);
			resolver.register(post.id, post);

			const note = await noteService.createNote(post.id, undefined, resolver, true);

			assert.strictEqual(note?.lang, null);
		});

		// JUICE: MastodonがcontentMap送出時にリージョンを主言語サブタグへ切り詰めてしまうため、
		// JUICE間連合ではリージョンを保持したnote.langそのものを_juice_langとして別途送出し、
		// 受信側はそちらを優先する(contentMapのみ・_juice_lang無しのMastodon/Akkoma等からの
		// ノートは、これまで通りcontentMapのキーがそのまま採用される)
		test('_juice_langがcontentMapより優先される(JUICE間連合、リージョン情報の保持)', async () => {
			const actor = createRandomActor();
			const post = {
				'@context': 'https://www.w3.org/ns/activitystreams',
				id: `${host}/notes/${secureRndstr(8)}`,
				type: 'Note',
				attributedTo: actor.id,
				to: 'https://www.w3.org/ns/activitystreams#Public',
				content: 'hello',
				// Mastodon互換のため主言語サブタグへ切り詰められたcontentMap
				contentMap: { en: 'hello' },
				// JUICE間連合用の、リージョンを保持した本来のnote.lang
				_juice_lang: 'en-US',
			};

			resolver.register(actor.id, actor);
			resolver.register(post.id, post);

			const note = await noteService.createNote(post.id, undefined, resolver, true);

			assert.strictEqual(note?.lang, 'en-US');
		});
	});

	describe('Name field', () => {
		test('Truncate long name', async () => {
			const actor = {
				...createRandomActor(),
				name: secureRndstr(129),
			};

			resolver.register(actor.id, actor);

			const user = await personService.createPerson(actor.id, resolver);

			assert.deepStrictEqual(user.name, actor.name.slice(0, 128));
		});

		test('Normalize empty name', async () => {
			const actor = {
				...createRandomActor(),
				name: '',
			};

			resolver.register(actor.id, actor);

			const user = await personService.createPerson(actor.id, resolver);

			assert.strictEqual(user.name, null);
		});
	});

	describe('alsoKnownAs field', () => {
		test('Handle alsoKnownAs as an array', async () => {
			const actor = {
				...createRandomActor(),
				alsoKnownAs: ['https://example.com/users/alice', 'https://example.com/users/alice2'],
			};

			resolver.register(actor.id, actor);

			const user = await personService.createPerson(actor.id, resolver);

			assert.deepStrictEqual(user.alsoKnownAs, actor.alsoKnownAs);
		});

		test('Handle alsoKnownAs as a string', async () => {
			const actor = {
				...createRandomActor(),
				alsoKnownAs: 'https://example.com/users/alice',
			};

			resolver.register(actor.id, actor);

			const user = await personService.createPerson(actor.id, resolver);

			assert.deepStrictEqual(user.alsoKnownAs, [actor.alsoKnownAs]);
		});

		test('Update person with alsoKnownAs as a string', async () => {
			const actor = createRandomActor();
			resolver.register(actor.id, actor);
			const user = await personService.createPerson(actor.id, resolver);

			const updatedActor = {
				...actor,
				alsoKnownAs: 'https://example.com/users/alice',
			};
			resolver.register(actor.id, updatedActor);

			await personService.updatePerson(actor.id, resolver, updatedActor);

			const updatedUser = await personService.fetchPerson(actor.id);
			assert.deepStrictEqual(updatedUser?.alsoKnownAs, [updatedActor.alsoKnownAs]);
		});
	});

	describe('Collection visibility', () => {
		test('Public following/followers', async () => {
			const actor = createRandomActor();
			actor.following = {
				id: `${actor.id}/following`,
				type: 'OrderedCollection',
				totalItems: 0,
				first: `${actor.id}/following?page=1`,
			};
			actor.followers = `${actor.id}/followers`;

			resolver.register(actor.id, actor);
			resolver.register(actor.followers, {
				id: actor.followers,
				type: 'OrderedCollection',
				totalItems: 0,
				first: `${actor.followers}?page=1`,
			});

			const user = await personService.createPerson(actor.id, resolver);
			const userProfile = await userProfilesRepository.findOneByOrFail({ userId: user.id });

			assert.deepStrictEqual(userProfile.followingVisibility, 'public');
			assert.deepStrictEqual(userProfile.followersVisibility, 'public');
		});

		test('Private following/followers', async () => {
			const actor = createRandomActor();
			actor.following = {
				id: `${actor.id}/following`,
				type: 'OrderedCollection',
				totalItems: 0,
				// first: …
			};
			actor.followers = `${actor.id}/followers`;

			resolver.register(actor.id, actor);
			//resolver.register(actor.followers, { … });

			const user = await personService.createPerson(actor.id, resolver);
			const userProfile = await userProfilesRepository.findOneByOrFail({ userId: user.id });

			assert.deepStrictEqual(userProfile.followingVisibility, 'private');
			assert.deepStrictEqual(userProfile.followersVisibility, 'private');
		});
	});

	describe('Renderer', () => {
		test('Render an announce with visibility: followers', () => {
			rendererService.renderAnnounce('https://example.com/notes/00example', {
				id: genAidx(Date.now()),
				visibility: 'followers',
			} as MiNote);
		});

		// JUICE: ダウンロードさせない小説のtxtは添付として送らず、小説ビューワーへのリンクにする。
		// フォロワー限定・指定したユーザー限定の投稿では、リンクを開いても読めないので、このサーバーでだけ読めることを知らせる
		describe('ダウンロードさせない小説のtxt', () => {
			const novelNote = (visibility: MiNote['visibility']) => ({
				id: genAidx(Date.now()),
				userId: 'author',
				text: 'あらすじ',
				cw: null,
				visibility,
				visibleUserIds: [],
				mentions: [],
				mentionedRemoteUsers: '[]',
				tags: [],
				emojis: [],
				fileIds: ['novelfile', 'image'],
				isNovel: true,
				isAIGenerated: false,
				hasPoll: false,
				replyId: null,
				renoteId: null,
				lang: null,
				localOnly: false,
			} as unknown as MiNote);
			const files = [
				{ id: 'novelfile', name: 'story.txt', type: 'text/plain', isNovel: true, novelDownloadDisabled: true, isSensitive: false, isAIGenerated: false, url: 'https://host1.test/files/a', comment: null, properties: {} },
				{ id: 'image', name: 'a.png', type: 'image/png', isNovel: false, novelDownloadDisabled: false, isSensitive: false, isAIGenerated: false, url: 'https://host1.test/files/b', comment: null, properties: {} },
			];

			beforeEach(() => {
				const repo = (rendererService as unknown as { driveFilesRepository: { findBy: unknown } }).driveFilesRepository;
				vi.spyOn(repo as { findBy: (...args: unknown[]) => unknown }, 'findBy').mockResolvedValue(files);
			});

			test('添付として送らず、小説ビューワーへのリンクを付ける(ほかの添付はそのまま)', async () => {
				const note = novelNote('public');
				const rendered = await rendererService.renderNote(note, false) as IPost & { _misskey_content: string; attachment: { url: string }[] };
				assert.deepStrictEqual(rendered.attachment.map(a => a.url), ['https://host1.test/files/b']);
				assert.ok((rendered.content as string).includes(`/notes/${note.id}/novel-viewer</a>`));
				assert.ok(rendered._misskey_content.endsWith(`📖 ${new URL(rendered.id!).origin}/notes/${note.id}/novel-viewer`));
			});

			test('フォロワー限定・指定したユーザー限定では、リンクの代わりにこのサーバーでだけ読めることを知らせる', async () => {
				for (const visibility of ['followers', 'specified'] as const) {
					const note = novelNote(visibility);
					const rendered = await rendererService.renderNote(note, false) as IPost & { _misskey_content: string; attachment: unknown[] };
					assert.strictEqual(rendered.attachment.length, 1);
					assert.ok(!(rendered.content as string).includes('/novel-viewer'), visibility);
					// 案内の文が入っている(言語の文言が見つからずにキーのまま出ていない)
					assert.ok(!rendered._misskey_content.includes('_juice.'), rendered._misskey_content);
					assert.ok(rendered._misskey_content.includes(visibility === 'followers' ? 'フォロワー限定' : '公開範囲を限った'), rendered._misskey_content);
					assert.ok(!rendered._misskey_content.includes('/novel-viewer'), visibility);
					assert.match(rendered._misskey_content, /^あらすじ\n\n📖 .+/);
				}
			});
		});

		// JUICE: 連合用のハッシュタグを付けて連合したチャンネルの投稿のうち、センシティブなチャンネルのものは、ほかのサーバーで隠してもらう
		describe('チャンネルの投稿', () => {
			const channelNote = (channelId: string | null) => ({
				id: genAidx(Date.now()),
				userId: 'author',
				text: 'hello\n\n#juice_channel_test',
				cw: null,
				visibility: 'public',
				visibleUserIds: [],
				mentions: [],
				mentionedRemoteUsers: '[]',
				tags: ['juice_channel_test'],
				emojis: [],
				fileIds: [],
				isNovel: false,
				isAIGenerated: false,
				hasPoll: false,
				replyId: null,
				renoteId: null,
				lang: null,
				localOnly: false,
				channelId,
			} as unknown as MiNote);

			const mockChannelSensitive = (isSensitive: boolean) => {
				const repo = (rendererService as unknown as { channelsRepository: { exists: unknown } }).channelsRepository;
				return vi.spyOn(repo as { exists: (...args: unknown[]) => unknown }, 'exists').mockResolvedValue(isSensitive);
			};

			test('センシティブなチャンネルの投稿はsensitiveにする', async () => {
				mockChannelSensitive(true);
				const rendered = await rendererService.renderNote(channelNote('channel1'), false);
				assert.strictEqual(rendered.sensitive, true);
				assert.ok((rendered.tag as { type: string; name?: string }[]).some(t => t.type === 'Hashtag' && t.name === '#juice_channel_test'));
			});

			test('センシティブでないチャンネル・チャンネルの外の投稿はそのまま', async () => {
				const spy = mockChannelSensitive(false);
				assert.strictEqual((await rendererService.renderNote(channelNote('channel1'), false)).sensitive, false);
				spy.mockClear();
				assert.strictEqual((await rendererService.renderNote(channelNote(null), false)).sensitive, false);
				assert.strictEqual(spy.mock.calls.length, 0);
			});
		});
	});

	describe('Featured', () => {
		test('Fetch featured notes from IActor', async () => {
			const actor = createRandomActor();
			actor.featured = `${actor.id}/collections/featured`;

			const featured = createRandomFeaturedCollection(actor, 5);

			resolver.register(actor.id, actor);
			resolver.register(actor.featured, featured);

			await personService.createPerson(actor.id, resolver);

			// All notes in `featured` are same-origin, no need to fetch notes again
			assert.deepStrictEqual(resolver.remoteGetTrials(), [actor.id, actor.featured]);

			// Created notes without resolving anything
			for (const item of featured.items as IPost[]) {
				const note = await noteService.fetchNote(item);
				assert.ok(note);
				assert.strictEqual(note.text, 'test test foo');
				assert.strictEqual(note.uri, item.id);
			}
		});

		test('Ignore featured notes from IActor pointing to another remote server', async () => {
			const actor1 = createRandomActor();
			actor1.featured = `${actor1.id}/collections/featured`;
			const actor2 = createRandomActor({ actorHost: 'https://host2.test' });

			const actor2Note = createRandomNote(actor2);
			const featured = createRandomFeaturedCollection(actor1, 0);
			(featured.items as IPost[]).push({
				...actor2Note,
				content: 'test test bar', // fraud!
			});

			resolver.register(actor1.id, actor1);
			resolver.register(actor1.featured, featured);
			resolver.register(actor2.id, actor2);
			resolver.register(actor2Note.id, actor2Note);

			await personService.createPerson(actor1.id, resolver);

			// actor2Note is from a different server and must not be fetched
			assert.deepStrictEqual(
				resolver.remoteGetTrials(),
				[actor1.id, actor1.featured],
			);

			const note = await noteService.fetchNote(actor2Note.id);
			assert.strictEqual(note, null);
		});

		test('Ignore featured collection on another remote server', async () => {
			const actor = createRandomActor();
			actor.featured = 'https://host2.test/collections/featured';

			const featured = createRandomFeaturedCollection(actor, 5);

			resolver.register(actor.id, actor);
			resolver.register(actor.featured, featured);

			await personService.createPerson(actor.id, resolver);

			assert.deepStrictEqual(resolver.remoteGetTrials(), [actor.id]);
		});

		test('Limit the number of featured items to resolve', async () => {
			const actor = createRandomActor();
			actor.featured = `${actor.id}/collections/featured`;

			const notes = createRandomNotes(actor, 300);
			const featured: ICollection = {
				'@context': 'https://www.w3.org/ns/activitystreams',
				type: 'Collection',
				id: actor.featured,
				totalItems: notes.length,
				items: notes.map(note => note.id),
			};

			resolver.register(actor.id, actor);
			resolver.register(actor.featured, featured);
			for (const note of notes) {
				resolver.register(note.id, note);
			}

			await personService.createPerson(actor.id, resolver);

			// Only the first 5 notes are fetched
			assert.deepStrictEqual(
				resolver.remoteGetTrials(),
				[actor.id, actor.featured, ...notes.slice(0, 5).map(note => note.id)],
			);
		});

		test('Fetch a note that is a featured note of the attributed actor', async () => {
			const actor = createRandomActor();
			actor.featured = `${actor.id}/collections/featured`;

			const featured = createRandomFeaturedCollection(actor, 5);
			const firstNote = (featured.items as NonTransientIPost[])[0];

			resolver.register(actor.id, actor);
			resolver.register(actor.featured, featured);
			resolver.register(firstNote.id, firstNote);

			const note = await noteService.createNote(firstNote.id as string, undefined, resolver);
			assert.strictEqual(note?.uri, firstNote.id);
		});
	});

	describe('Quote', () => {
		test('Resolve the quoted note with the same resolver', async () => {
			const actor = createRandomActor();
			const quoted = createRandomNote(actor);
			const note: NonTransientIPost = {
				...createRandomNote(actor),
				_misskey_quote: quoted.id,
			};

			resolver.register(actor.id, actor);
			resolver.register(quoted.id, quoted);
			resolver.register(note.id, note);

			const created = await noteService.createNote(note.id, undefined, resolver, true);
			assert.ok(created);
			assert.ok(created.renoteId);

			// The quoted note is fetched through the given resolver,
			// so that the recursion limit applies to the whole quote chain
			assert.ok(resolver.remoteGetTrials().includes(quoted.id));

			const quotedNote = await noteService.fetchNote(quoted.id);
			assert.strictEqual(created.renoteId, quotedNote?.id);
		});
	});

	describe('Images', () => {
		test('Render image document with dimensions', () => {
			const rendered = rendererService.renderDocument({
				id: genAidx(Date.now()),
				type: 'image/png',
				webpublicType: null,
				url: 'https://example.test/files/image.png',
				webpublicUrl: null,
				comment: null,
				isSensitive: false,
				properties: { width: 3600, height: 1890 },
				uri: null,
				userHost: null,
				isLink: false,
				webpublicAccessKey: null,
			} as MiDriveFile);

			assert.strictEqual(rendered.type, 'Document');
			assert.strictEqual(rendered.mediaType, 'image/png');
			assert.strictEqual(rendered.width, 3600);
			assert.strictEqual(rendered.height, 1890);
		});

		test('Create images', async () => {
			const imageObject: IApDocument = {
				type: 'Document',
				mediaType: 'image/png',
				url: 'http://host1.test/foo.png',
				name: '',
			};
			const driveFile = await imageService.createImage(
				await createRandomRemoteUser(resolver, personService),
				imageObject,
			);
			assert.ok(driveFile && !driveFile.isLink);

			const sensitiveImageObject: IApDocument = {
				type: 'Document',
				mediaType: 'image/png',
				url: 'http://host1.test/bar.png',
				name: '',
				sensitive: true,
			};
			const sensitiveDriveFile = await imageService.createImage(
				await createRandomRemoteUser(resolver, personService),
				sensitiveImageObject,
			);
			assert.ok(sensitiveDriveFile && !sensitiveDriveFile.isLink);
		});

		test('cacheRemoteFiles=false disables caching', async () => {
			updateMeta({ ...metaInitial, cacheRemoteFiles: false });

			const imageObject: IApDocument = {
				type: 'Document',
				mediaType: 'image/png',
				url: 'http://host1.test/foo.png',
				name: '',
			};
			const driveFile = await imageService.createImage(
				await createRandomRemoteUser(resolver, personService),
				imageObject,
			);
			assert.ok(driveFile && driveFile.isLink);

			const sensitiveImageObject: IApDocument = {
				type: 'Document',
				mediaType: 'image/png',
				url: 'http://host1.test/bar.png',
				name: '',
				sensitive: true,
			};
			const sensitiveDriveFile = await imageService.createImage(
				await createRandomRemoteUser(resolver, personService),
				sensitiveImageObject,
			);
			assert.ok(sensitiveDriveFile && sensitiveDriveFile.isLink);
		});

		test('cacheRemoteSensitiveFiles=false only affects sensitive files', async () => {
			updateMeta({ ...metaInitial, cacheRemoteSensitiveFiles: false });

			const imageObject: IApDocument = {
				type: 'Document',
				mediaType: 'image/png',
				url: 'http://host1.test/foo.png',
				name: '',
			};
			const driveFile = await imageService.createImage(
				await createRandomRemoteUser(resolver, personService),
				imageObject,
			);
			assert.ok(driveFile && !driveFile.isLink);

			const sensitiveImageObject: IApDocument = {
				type: 'Document',
				mediaType: 'image/png',
				url: 'http://host1.test/bar.png',
				name: '',
				sensitive: true,
			};
			const sensitiveDriveFile = await imageService.createImage(
				await createRandomRemoteUser(resolver, personService),
				sensitiveImageObject,
			);
			assert.ok(sensitiveDriveFile && sensitiveDriveFile.isLink);
		});

		test('Link is not an attachment files', async () => {
			const linkObject: IObject = {
				type: 'Link',
				href: 'https://example.com/',
			};
			const driveFile = await imageService.createImage(
				await createRandomRemoteUser(resolver, personService),
				linkObject,
			);
			assert.strictEqual(driveFile, null);
		});
	});

	describe('JSON-LD', () => {
		test('Compaction', async () => {
			const jsonLd = jsonLdService.use();

			const object = {
				'@context': [
					'https://www.w3.org/ns/activitystreams',
					{
						_misskey_quote: 'https://misskey-hub.net/ns#_misskey_quote',
						unknown: 'https://example.org/ns#unknown',
						undefined: null,
					},
				],
				id: 'https://example.com/notes/42',
				type: 'Note',
				attributedTo: 'https://example.com/users/1',
				to: ['https://www.w3.org/ns/activitystreams#Public'],
				content: 'test test foo',
				_misskey_quote: 'https://example.com/notes/1',
				unknown: 'test test bar',
				undefined: 'test test baz',
			};
			const compacted = await jsonLd.compact(object);

			assert.deepStrictEqual(compacted, {
				'@context': CONTEXT,
				id: 'https://example.com/notes/42',
				type: 'Note',
				attributedTo: 'https://example.com/users/1',
				to: 'as:Public',
				content: 'test test foo',
				_misskey_quote: 'https://example.com/notes/1',
				'https://example.org/ns#unknown': 'test test bar',
				// undefined: 'test test baz',
			});
		});

		// JUICE: リポジトリを組織へ移したのに合わせて独自プロパティの名前空間を変えた。古い名前空間のJUICEから
		// LD署名付き(リレー経由)で届いたactivityも、独自プロパティを読めること
		describe('JUICE独自プロパティの名前空間', () => {
			const legacy = LEGACY_JUICE_NAMESPACES[0];
			const legacyContext = JSON.parse(JSON.stringify(CONTEXT).replaceAll(JUICE_NAMESPACE, legacy));
			const juiceProperties = {
				_juice_isAIGenerated: true,
				_juice_isNovel: true,
				_juice_lang: 'ja',
				_juice_summaryIsAIGeneratedFallback: false,
				_juice_originalCw: 'もとのCW',
			};
			const createActivity = (context: unknown) => ({
				'@context': context,
				id: 'https://remote.example/notes/1/activity',
				type: 'Create',
				actor: 'https://remote.example/users/1',
				object: {
					id: 'https://remote.example/notes/1',
					type: 'Note',
					attributedTo: 'https://remote.example/users/1',
					content: 'test',
					...juiceProperties,
				},
			});

			test('古い名前空間のプロパティは、compactすると完全なIRIのキーになり、読み替えると短い名前と元の値に戻る', async () => {
				const jsonLd = jsonLdService.use();
				// eslint-disable-next-line @typescript-eslint/no-explicit-any
				const compacted = await jsonLd.compact(createActivity(legacyContext)) as any;

				// compactしただけでは、今の名前空間の短い名前にならない
				for (const [name, value] of Object.entries(juiceProperties)) {
					assert.strictEqual(compacted.object[name], undefined);
					assert.strictEqual(compacted.object[`${legacy}${name}`], value);
				}

				normalizeLegacyJuiceProperties(compacted);
				for (const [name, value] of Object.entries(juiceProperties)) {
					assert.strictEqual(compacted.object[name], value);
				}
				assert.ok(Object.keys(compacted.object).every(key => !key.startsWith(legacy)));
				assert.strictEqual(compacted.object.content, 'test');
			});

			test('今の名前空間のプロパティは、compactしても短い名前のまま', async () => {
				const jsonLd = jsonLdService.use();
				// eslint-disable-next-line @typescript-eslint/no-explicit-any
				const compacted = await jsonLd.compact(createActivity(CONTEXT)) as any;
				for (const [name, value] of Object.entries(juiceProperties)) {
					assert.strictEqual(compacted.object[name], value);
				}
			});

			test('短い名前のキーが既にあれば、古い名前空間のキーでは上書きしない', () => {
				const object = { _juice_isNovel: false, [`${legacy}_juice_isNovel`]: true, [`${legacy}unknown`]: 'x' };
				normalizeLegacyJuiceProperties(object);
				assert.deepStrictEqual(object, { _juice_isNovel: false });
			});
		});
	});
});
