/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import { DI } from '@/di-symbols.js';
import type { AbuseUserReportsRepository, DrawRoomsRepository } from '@/models/_.js';
import { awaitAll } from '@/misc/prelude/await-all.js';
import type { MiAbuseUserReport } from '@/models/AbuseUserReport.js';
import { bindThis } from '@/decorators.js';
import { IdService } from '@/core/IdService.js';
import type { Packed } from '@/misc/json-schema.js';
import { visibleUserIdsForViewer } from '@/misc/mutual-only.js';
import { UserEntityService } from './UserEntityService.js';
import { NoteEntityService } from './NoteEntityService.js';
import { ChatEntityService } from './ChatEntityService.js';

@Injectable()
export class AbuseUserReportEntityService {
	constructor(
		@Inject(DI.abuseUserReportsRepository)
		private abuseUserReportsRepository: AbuseUserReportsRepository,

		@Inject(DI.drawRoomsRepository)
		private drawRoomsRepository: DrawRoomsRepository,

		private userEntityService: UserEntityService,
		private noteEntityService: NoteEntityService,
		private chatEntityService: ChatEntityService,
		private idService: IdService,
	) {
	}

	@bindThis
	public async pack(
		src: MiAbuseUserReport['id'] | MiAbuseUserReport,
		hint?: {
			packedReporter?: Packed<'UserDetailedNotMe'>,
			packedTargetUser?: Packed<'UserDetailedNotMe'>,
			packedAssignee?: Packed<'UserDetailedNotMe'>,
		},
	) {
		const report = typeof src === 'object' ? src : await this.abuseUserReportsRepository.findOneByOrFail({ id: src });

		return await awaitAll({
			id: report.id,
			createdAt: this.idService.parse(report.id).date.toISOString(),
			comment: report.comment,
			resolved: report.resolved,
			reporterId: report.reporterId,
			targetUserId: report.targetUserId,
			assigneeId: report.assigneeId,
			reporter: hint?.packedReporter ?? this.userEntityService.pack(report.reporter ?? report.reporterId, null, {
				schema: 'UserDetailedNotMe',
			}),
			targetUser: hint?.packedTargetUser ?? this.userEntityService.pack(report.targetUser ?? report.targetUserId, null, {
				schema: 'UserDetailedNotMe',
			}),
			assignee: report.assigneeId ? hint?.packedAssignee ?? this.userEntityService.pack(report.assignee ?? report.assigneeId, null, {
				schema: 'UserDetailedNotMe',
			}) : null,
			forwarded: report.forwarded,
			resolvedAs: report.resolvedAs,
			moderationNote: report.moderationNote,
			// JUICE: 通報カテゴリ・対象コンテンツ種別
			category: report.category,
			targetType: report.targetType,
			// JUICE: 通報された特定のノート/メッセージのみ、可視性制限を無視してモデレーター向けにプレビューする
			// (対象が削除済み・存在しない場合はnullを返す。一般的な閲覧機能ではなく、通報されたコンテンツ単位でのみ開放する)
			// JUICE: 「相互のみ」の宛先の一覧(投稿した人の相互フォローの人)は、本文の確認には要らないので渡さない
			targetNote: report.targetNoteId
				? this.noteEntityService.pack(report.targetNote ?? report.targetNoteId, null, { detail: false, skipHide: true })
					.then(note => {
						if (note.isMutualOnly && note.visibleUserIds != null) note.visibleUserIds = visibleUserIdsForViewer(note, null);
						return note;
					})
					.catch(() => null)
				: null,
			targetChatMessage: report.targetChatMessageId
				? this.chatEntityService.packMessageDetailed(report.targetChatMessage ?? report.targetChatMessageId).catch(() => null)
				: null,
			// JUICE: 通報された絵チャの部屋・部屋のチャットの発言(通報した時点の写しと、部屋が今も残っているか)
			targetDrawRoom: report.targetDrawRoomId != null && report.targetDrawRoomSnapshot != null
				? this.packTargetDrawRoom(report.targetDrawRoomId, report.targetDrawRoomSnapshot)
				: null,
			// JUICE: 通報者が記述した状況の詳細
			situationDetail: report.situationDetail,
		});
	}

	@bindThis
	private async packTargetDrawRoom(roomId: string, snapshot: NonNullable<MiAbuseUserReport['targetDrawRoomSnapshot']>) {
		return {
			id: roomId,
			exists: await this.drawRoomsRepository.existsBy({ id: roomId }),
			title: snapshot.title,
			ownerId: snapshot.ownerId,
			visibility: snapshot.visibility,
			message: snapshot.message != null ? {
				id: snapshot.message.id,
				userId: snapshot.message.userId,
				text: snapshot.message.text,
				createdAt: new Date(snapshot.message.createdAt).toISOString(),
			} : null,
		};
	}

	@bindThis
	public async packMany(
		reports: MiAbuseUserReport[],
	) {
		const _reporters = reports.map(({ reporter, reporterId }) => reporter ?? reporterId);
		const _targetUsers = reports.map(({ targetUser, targetUserId }) => targetUser ?? targetUserId);
		const _assignees = reports.map(({ assignee, assigneeId }) => assignee ?? assigneeId).filter(x => x != null);
		const _userMap = await this.userEntityService.packMany(
			[..._reporters, ..._targetUsers, ..._assignees],
			null,
			{ schema: 'UserDetailedNotMe' },
		).then(users => new Map(users.map(u => [u.id, u])));
		return Promise.all(
			reports.map(report => {
				const packedReporter = _userMap.get(report.reporterId);
				const packedTargetUser = _userMap.get(report.targetUserId);
				const packedAssignee = report.assigneeId != null ? _userMap.get(report.assigneeId) : undefined;
				return this.pack(report, { packedReporter, packedTargetUser, packedAssignee });
			}),
		);
	}
}
