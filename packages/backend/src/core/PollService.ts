/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import { In, IsNull, Not } from 'typeorm';
import { DI } from '@/di-symbols.js';
import type { NotesRepository, UsersRepository, PollsRepository, PollVotesRepository, MiUser } from '@/models/_.js';
import type { MiNote } from '@/models/Note.js';
import type { MiRemoteUser } from '@/models/User.js';
import { RelayService } from '@/core/RelayService.js';
import { IdService } from '@/core/IdService.js';
import { GlobalEventService } from '@/core/GlobalEventService.js';
import { ApRendererService } from '@/core/activitypub/ApRendererService.js';
import { UserEntityService } from '@/core/entities/UserEntityService.js';
import { ApDeliverManagerService } from '@/core/activitypub/ApDeliverManagerService.js';
import { addressMutualOnlyNote, mutualOnlyCopyUri } from '@/core/activitypub/misc/mutual-only-delivery.js';
import { getApId } from '@/core/activitypub/type.js';
import { bindThis } from '@/decorators.js';
import { UserBlockingService } from '@/core/UserBlockingService.js';
import { trackPromise } from '@/misc/promise-tracker.js';

@Injectable()
export class PollService {
	constructor(
		@Inject(DI.usersRepository)
		private usersRepository: UsersRepository,

		@Inject(DI.notesRepository)
		private notesRepository: NotesRepository,

		@Inject(DI.pollsRepository)
		private pollsRepository: PollsRepository,

		@Inject(DI.pollVotesRepository)
		private pollVotesRepository: PollVotesRepository,

		private userEntityService: UserEntityService,
		private idService: IdService,
		private relayService: RelayService,
		private globalEventService: GlobalEventService,
		private userBlockingService: UserBlockingService,
		private apRendererService: ApRendererService,
		private apDeliverManagerService: ApDeliverManagerService,
	) {
	}

	@bindThis
	public async vote(user: MiUser, note: MiNote, choice: number) {
		const poll = await this.pollsRepository.findOneBy({ noteId: note.id });

		if (poll == null) throw new Error('poll not found');

		// Check whether is valid choice
		if (poll.choices[choice] == null) throw new Error('invalid choice param');

		// Check blocking
		if (note.userId !== user.id) {
			const blocked = await this.userBlockingService.checkBlocked(note.userId, user.id);
			if (blocked) {
				throw new Error('blocked');
			}
		}

		// if already voted
		const exist = await this.pollVotesRepository.findBy({
			noteId: note.id,
			userId: user.id,
		});

		if (poll.multiple) {
			if (exist.some(x => x.choice === choice)) {
				throw new Error('already voted');
			}
		} else if (exist.length !== 0) {
			throw new Error('already voted');
		}

		await this.pollVotesRepository.insert({
			id: this.idService.gen(),
			noteId: note.id,
			userId: user.id,
			choice: choice,
		});

		// Increment votes count
		const index = choice + 1; // In SQL, array index is 1 based
		await this.pollsRepository.query('UPDATE poll SET votes[$1] = votes[$1] + 1 WHERE "noteId" = $2', [index, poll.noteId]);

		this.globalEventService.publishNoteStream(note, 'pollVoted', {
			choice: choice,
			userId: user.id,
		});
	}

	@bindThis
	public async deliverQuestionUpdate(noteId: MiNote['id']) {
		const note = await this.notesRepository.findOneBy({ id: noteId });
		if (note == null) throw new Error('note not found');

		if (note.localOnly) return;

		const user = await this.usersRepository.findOneBy({ id: note.userId });
		if (user == null) throw new Error('note not found');

		if (this.userEntityService.isLocalUser(user)) {
			// JUICE: 「相互のみ」のノートは、ノートを届けたサーバーにだけ送る
			if (note.isMutualOnly) {
				await this.deliverMutualOnlyQuestionUpdate(user, note);
				return;
			}

			const apNote = await this.apRendererService.renderNote(note, false);
			const activity = this.apRendererService.renderUpdate(apNote, user);

			// JUICE: フォロワー限定・指名のノートは、アクティビティの宛先もノートと同じにする
			if (note.visibility === 'followers' || note.visibility === 'specified') {
				activity.to = apNote.to;
				activity.cc = apNote.cc;
			}

			const content = this.apRendererService.addContext(activity);

			// JUICE: 届け先も、ノートの公開範囲に合わせる
			// (指名は宛先の人だけ。フォロワーへ送るのは指名以外、リレーへ送るのは公開のノートだけ)
			if (note.visibility === 'specified') {
				const userIds = [...new Set([...note.visibleUserIds, ...note.mentions])];
				const users = userIds.length > 0 ? await this.usersRepository.findBy({ id: In(userIds), host: Not(IsNull()) }) : [];
				const remoteUsers = users.filter((u): u is MiRemoteUser => this.userEntityService.isRemoteUser(u));
				if (remoteUsers.length === 0) return;

				const delivering = this.apDeliverManagerService.deliverToUsers(user, content, remoteUsers);
				trackPromise(delivering);
				await delivering;
				return;
			}

			this.apDeliverManagerService.deliverToFollowers(user, content);

			if (note.visibility === 'public') {
				this.relayService.deliverToRelays(user, content);
			}
		}
	}

	// JUICE: 「相互のみ」のノートの投票の更新を配送する(届け先と宛先の書き方は、ノートを投稿したときと同じ)
	@bindThis
	private async deliverMutualOnlyQuestionUpdate(user: { id: MiUser['id']; host: null; }, note: MiNote): Promise<void> {
		const apNote = await this.apRendererService.renderNote(note, false);

		const delivering = this.apDeliverManagerService.deliverMutualOnly(user, note, copy => {
			const object = addressMutualOnlyNote(apNote, copy);
			const activity = this.apRendererService.renderUpdate(object, user);
			// 公開のノートではないので、アクティビティの宛先もノートと同じにする
			return this.apRendererService.addContext({ ...activity, id: mutualOnlyCopyUri(getApId(activity), copy), to: object.to });
		});
		trackPromise(delivering);
		await delivering;
	}
}
