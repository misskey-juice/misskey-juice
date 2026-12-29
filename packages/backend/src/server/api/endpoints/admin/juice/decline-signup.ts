/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Endpoint } from '@/server/api/endpoint-base.js';
import { MiSignupApprovalCheck } from '@/models/SignupApprovalCheck.js';
import { MiUsedUsername } from '@/models/UsedUsername.js';
import { MiUser } from '@/models/User.js';
import type { SignupApprovalChecksRepository, UserProfilesRepository, UsersRepository } from '@/models/_.js';
import { DI } from '@/di-symbols.js';
import { ApiError } from '@/server/api/error.js';
import { ModerationLogService } from '@/core/ModerationLogService.js';
import { EmailService } from '@/core/email/EmailService.js';
import { EmailI18nService } from '@/core/EmailI18nService.js';
import { GlobalEventService } from '@/core/GlobalEventService.js';

export const meta = {
	tags: ['admin'],

	requireCredential: true,
	// JUICE: モデレーター/管理者、またはcanApproveSignupsロールポリシーを持つユーザーのみ許可
	requiredRolePolicyOrModerator: 'canApproveSignups',
	kind: 'write:admin:juice-decline-signup',

	errors: {
		noSuchUser: {
			message: 'No such user.',
			code: 'NO_SUCH_USER',
			id: '37965999-8bb5-4cf6-aaa4-41f57fa2f8a8',
			httpStatusCode: 404,
		},
		alreadyApproved: {
			message: 'The user is already approved.',
			code: 'ALREADY_APPROVED',
			id: '8e2bd22e-44b4-4cd2-8faa-147bfbe6998a',
			httpStatusCode: 400,
		},
	},
} as const;

export const paramDef = {
	type: 'object',
	properties: {
		userId: { type: 'string', format: 'misskey:id' },
		// JUICE
		reason: { type: 'string', maxLength: 1024 },
	},
	required: ['userId', 'reason'],
} as const;

@Injectable()
export default class extends Endpoint<typeof meta, typeof paramDef> { // eslint-disable-line import/no-default-export
	constructor(
		@Inject(DI.usersRepository)
		private usersRepository: UsersRepository,

		@Inject(DI.userProfilesRepository)
		private userProfilesRepository: UserProfilesRepository,

		@Inject(DI.signupApprovalChecksRepository)
		private signupApprovalChecksRepository: SignupApprovalChecksRepository,

		@Inject(DI.db)
		private db: DataSource,

		private moderationLogService: ModerationLogService,
		private emailService: EmailService,
		private emailI18nService: EmailI18nService,
		private globalEventService: GlobalEventService,
	) {
		super(meta, paramDef, async (ps, me) => {
			const user = await this.usersRepository.findOneBy({ id: ps.userId });
			if (user == null) {
				throw new ApiError(meta.errors.noSuchUser);
			}
			if (user.approved) {
				throw new ApiError(meta.errors.alreadyApproved);
			}

			// user_profileはuserにON DELETE CASCADEされているため、削除前に読んでおく必要がある
			const profile = await this.userProfilesRepository.findOneBy({ userId: user.id });

			// JUICE: signup_approval_check.userIdはuserにON DELETE SET NULLされているため、
			// user削除後にuserIdで検索してももう一致しない。削除前にidを控えておき、
			// 後続の更新はこのidで行う
			const check = await this.signupApprovalChecksRepository.findOneBy({ userId: user.id });

			// 承認前(approved: false)のアカウントは、サインインもAPI利用も全面的にブロックされているため
			// ノート・ファイル等の実データを一切持ち得ない。そのため DeleteAccountService の非同期キュー経由の
			// 削除(ノート/ファイル削除 → soft delete → 後日キューワーカーが物理削除)は使わず、この場で
			// 直接物理削除する。DeleteAccountService 経由だと、実際の usersRepository.delete() は非同期
			// キュージョブが処理するまで発生しないため、却下直後に同じユーザー名で再登録しようとすると
			// (used_username からは削除済みでも) user テーブルの重複チェックで弾かれてしまう。
			// user_profile / user_keypair / role_assignment 等は外部キーの ON DELETE CASCADE で連鎖削除される。
			//
			// JUICE: 冒頭のapprovedチェックとこの削除の間に同時に承認(admin/juice/approve-signup)が
			// 割り込むTOCTOUを防ぐため、WHERE句にapproved=falseを含めた条件付きDELETEで原子的に排他する。
			// メール送信・ログ記録等の副作用は、この削除が実際に成功した場合にのみ行う
			//
			// JUICE: アカウントの削除・引換コードの状態・ユーザー名の解放は、途中で落ちても食い違わない
			// (アカウントは消えたのに「審査待ち」のまま残る・ユーザー名が使えないまま残る)よう、まとめて書く
			const declined = await this.db.transaction(async em => {
				const deleteResult = await em.delete(MiUser, { id: user.id, approved: false });
				if (deleteResult.affected === 0) return false;

				// ユーザー行を削除した後に引換コードの状態を更新する(JUICE)。
				// FKはON DELETE SET NULLなので、削除後もこのレコード自体は残り、
				// メールアドレスを持たない申請者でもコードから却下された理由を確認できる。
				// ただしuserIdカラム自体は削除と同時にNULLへ更新されてしまっているため、
				// 削除前に控えておいたidで更新対象を特定する
				if (check != null) {
					await em.update(MiSignupApprovalCheck, { id: check.id }, {
						status: 'declined',
						reason: ps.reason,
						reviewerId: me.id,
						reviewedAt: new Date(),
					});
				}

				// 却下されたアカウントは一度も承認されておらず実質的に使われていないため、
				// 通常のアカウント削除(used_usernameを残してユーザー名の再利用を防ぐ)とは異なり、
				// 却下後は同じユーザー名で再度登録申請できるようにする。
				// usernameLower は select: false のため findOneBy では取得できておらず、
				// SignupService と同じ username.toLowerCase() で代用する
				await em.delete(MiUsedUsername, { username: user.username.toLowerCase() });
				return true;
			});
			if (!declined) {
				// 割り込んだのが承認ならアカウントは承認済みになっていて、却下ならアカウントはもう無い
				const exists = await this.usersRepository.existsBy({ id: user.id });
				throw new ApiError(exists ? meta.errors.alreadyApproved : meta.errors.noSuchUser);
			}

			// JUICE: キャッシュしているユーザーの情報を捨てさせる
			this.globalEventService.publishInternalEvent('localUserUpdated', { id: user.id });

			if (profile?.email != null) {
				const lang = await this.emailI18nService.resolveLang(profile.emailLang);
				const i18n = this.emailI18nService.getI18n(lang);
				this.emailService.sendEmail(profile.email, i18n.t('_email.signupDeclined.subject'),
					i18n.t('_email.signupDeclined.html', { reason: ps.reason }),
					i18n.t('_email.signupDeclined.text', { reason: ps.reason }));
			}

			this.moderationLogService.log(me, 'declineSignup', {
				userId: user.id,
				userUsername: user.username,
				userHost: user.host,
				reason: ps.reason,
			});
		});
	}
}
