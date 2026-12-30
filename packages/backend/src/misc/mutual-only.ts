/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { MiUser } from '@/models/User.js';

// JUICE: 公開範囲「相互のみ」のノートの宛先の扱い。
// 宛先(visibleUserIds)は、投稿した時点で投稿した人と相互フォローだった人の一覧になっている。
// 誰と相互フォローかは、フォロー・フォロワーを隠している人でも分かってしまう情報なので、
// 一覧はノートと一緒には渡さない。見る人には、その人自身が宛先に入っているかどうかだけを渡す。
// 投稿した人にも渡さない(「相互のみ」を知らないクライアントは、返信や書き直しのときに元のノートの宛先を
// 写して指名で投稿するので、渡すと一覧がそのまま宛先の人みんなに見えてしまう)。
// 例外は、本人が自分のノートをエクスポートしたファイルだけ(ExportNotesProcessorService。本人のデータなのでそのまま入る)

type MutualOnlyNoteLike = {
	isMutualOnly?: boolean | null;
	visibleUserIds?: MiUser['id'][] | null;
};

type MutualOnlyNoteTree = MutualOnlyNoteLike & {
	reply?: MutualOnlyNoteTree | null;
	renote?: MutualOnlyNoteTree | null;
};

/**
 * 見る人に渡してよい宛先を返す。
 * 「相互のみ」のノートは、誰が見るときも(投稿した人、ログインしていない人、モデレーターを含む)、
 * 見る人自身だけ(宛先に入っているとき)を残す。それ以外のノートは、そのまま返す
 */
export function visibleUserIdsForViewer(note: MutualOnlyNoteLike, viewerId: MiUser['id'] | null): MiUser['id'][] {
	const visibleUserIds = note.visibleUserIds ?? [];
	if (note.isMutualOnly !== true) return visibleUserIds;
	return visibleUserIds.filter(id => id === viewerId);
}

/**
 * 見る人に渡す前に、宛先を絞る必要があるかどうか
 * (「相互のみ」のノートで、宛先に見る人自身のほかの人が入っているとき)
 */
export function hasMutualOnlyRecipientsToHide(note: MutualOnlyNoteLike, viewerId: MiUser['id'] | null): boolean {
	if (note.isMutualOnly !== true) return false;
	return (note.visibleUserIds ?? []).some(id => id !== viewerId);
}

/**
 * ノートと、その中に入っている返信先・Renote元の宛先を、見る人に渡してよいものだけにする。
 * 元のノートは書き換えない。絞るところが無ければ元のノートをそのまま返し、あれば、そこまでを写したものを返す
 */
export function limitMutualOnlyRecipients<T extends MutualOnlyNoteTree>(note: T, viewerId: MiUser['id'] | null): T {
	const reply = note.reply != null ? limitMutualOnlyRecipients(note.reply, viewerId) : note.reply;
	const renote = note.renote != null ? limitMutualOnlyRecipients(note.renote, viewerId) : note.renote;
	const shouldLimit = hasMutualOnlyRecipientsToHide(note, viewerId);

	if (!shouldLimit && reply === note.reply && renote === note.renote) return note;

	const limited: MutualOnlyNoteTree = { ...note };
	if (shouldLimit) limited.visibleUserIds = visibleUserIdsForViewer(note, viewerId);
	if (reply !== note.reply) limited.reply = reply;
	if (renote !== note.renote) limited.renote = renote;
	return limited as T;
}
