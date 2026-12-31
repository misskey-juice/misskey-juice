/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { getApId, getApIds, isMention } from '@/core/activitypub/type.js';
import type { IPost } from '@/core/activitypub/type.js';
import { toArray, unique } from '@/misc/prelude/array.js';
import type { MiNote } from '@/models/Note.js';
import type { MiUser } from '@/models/User.js';

// JUICE: 公開範囲「相互のみ」のノートを、ほかのサーバーへどう送るか。
//
// - 宛先の一覧をそのまま宛先(to)に書いて送ると、受け取ったどのサーバーにも、投稿した人の相互フォローの人がぜんぶ分かってしまう。
//   そこで、届け先のサーバーごとに分けて、そのサーバーにいる宛先の人だけを書いたものを送る。
//   同じサーバーの人が何人いても、共有inboxがあれば1回で届く。
// - Misskey 系のサーバーは、指名のノートの宛先もメンションに数えて、上限を超えるノートは丸ごと捨てる(1人にも届かない)。
//   そこで、同じサーバーに宛先の人が多いときは、上限を超えないように何組かに分けて送る。
//   受け取る側は、同じURIのノートを2回めからは捨てるので、2組めからはURIを変えて、別のノートとして渡す。
//   どの人にも、自分が入っている組のノートが1つだけ見える。

/** Misskey 系のサーバーが、1つのノートで受け付けるメンションの数(ロールの mentionLimit の、はじめの値) */
export const RECEIVER_MENTION_LIMIT = 20;

export type MutualOnlyDeliveryTarget = Pick<MiUser, 'id' | 'host' | 'uri' | 'inbox' | 'sharedInbox'>;

/** ほかのサーバーへ送る1組分 */
export type MutualOnlyCopy = {
	/** 同じサーバーへ送る中での番号。0が元のノートで、1からは分けて送るもの */
	index: number;
	/** この組の人のURI(本文でメンションした人と返信先の人は入らない。その人たちは、元のノートの宛先に書いてある) */
	recipientUris: string[];
	/** 届け先のinbox。値は、共有inboxかどうか */
	inboxes: Map<string, boolean>;
	/** 返信先(inReplyTo)を書かずに、返信ではないノートとして渡すかどうか */
	omitsReplyTarget: boolean;
};

type Member = {
	id: MiUser['id'];
	uri: string | null;
	inbox: string | null;
	isSharedInbox: boolean;
	isMentioned: boolean;
};

/** 同じサーバーにいる人。ホスト名が違っても、同じinboxに届く人は同じサーバーとして扱う */
type ServerGroup = {
	hosts: Set<string>;
	inboxes: Map<string, boolean>;
	members: Member[];
};

function groupByServer(users: MutualOnlyDeliveryTarget[], mentionedUserIds: Set<MiUser['id']>): ServerGroup[] {
	const groups = new Set<ServerGroup>();
	const groupOfHost = new Map<string, ServerGroup>();
	const groupOfInbox = new Map<string, ServerGroup>();

	for (const user of users) {
		// このサーバーの人には配送しない
		if (user.host == null) continue;

		const inbox = user.sharedInbox ?? user.inbox;
		const sameHost = groupOfHost.get(user.host);
		const sameInbox = inbox != null ? groupOfInbox.get(inbox) : undefined;
		const group: ServerGroup = sameHost ?? sameInbox ?? { hosts: new Set(), inboxes: new Map(), members: [] };

		// 別々に見つかっていた2つの組が、この人で同じサーバーだと分かった
		if (sameHost != null && sameInbox != null && sameHost !== sameInbox) {
			for (const host of sameInbox.hosts) {
				group.hosts.add(host);
				groupOfHost.set(host, group);
			}
			for (const [url, isShared] of sameInbox.inboxes) {
				group.inboxes.set(url, isShared);
				groupOfInbox.set(url, group);
			}
			group.members.push(...sameInbox.members);
			groups.delete(sameInbox);
		}

		groups.add(group);
		group.hosts.add(user.host);
		groupOfHost.set(user.host, group);
		if (inbox != null) {
			group.inboxes.set(inbox, user.sharedInbox != null);
			groupOfInbox.set(inbox, group);
		}
		group.members.push({
			id: user.id,
			uri: user.uri,
			inbox,
			isSharedInbox: user.sharedInbox != null,
			isMentioned: mentionedUserIds.has(user.id),
		});
	}

	return [...groups];
}

/**
 * その組に入れられる人数
 *
 * 元のノートには、メンションした人(返信先の人を含む)も宛先に書いてあるので、その分を引く。
 * 2組めからはメンションを書かないが、受け取る側は返信先の人をいつもメンションに足すので、1人分を空けておく
 */
function capacityOf(index: number, mentionedCount: number): number {
	return index === 0 ? Math.max(0, RECEIVER_MENTION_LIMIT - mentionedCount) : RECEIVER_MENTION_LIMIT - Math.min(1, mentionedCount);
}

/**
 * 「相互のみ」のノートを、どのサーバーへ、どの人を宛先に書いて送るかを決める
 *
 * @param users 宛先の人(本文でメンションした人・返信先の人も入っている)。並び順で組を分けるので、投稿したときと同じ順(ノートに保存した順)で渡す
 * @param note 送るノート。mentions には、本文でメンションした人と返信先の人が入っている
 * @param missingCount 宛先だった人のうち、もう情報が残っていない人の数。どのサーバーの人だったか分からないので、
 * どのサーバーにもその人たちの分の組があったかもしれないものとして、多めに作る
 */
export function planMutualOnlyCopies(users: MutualOnlyDeliveryTarget[], note: Pick<MiNote, 'mentions' | 'replyUserId'>, missingCount = 0): MutualOnlyCopy[] {
	const mentioned = new Set(note.mentions);
	const copies: MutualOnlyCopy[] = [];

	for (const group of groupByServer(users, mentioned)) {
		// inboxが1つも分からないサーバーには配送できない
		if (group.inboxes.size === 0) continue;

		const recipients = group.members.filter(member => !member.isMentioned);
		const total = recipients.length + missingCount;
		const hasReplyTarget = group.members.some(member => member.id === note.replyUserId);

		for (let index = 0, start = 0; index === 0 || start < total; index++) {
			const end = start + capacityOf(index, mentioned.size);
			const members = recipients.slice(start, end);
			start = end;

			// 共有inboxの無いサーバーでは、その組の人(元のノートなら、メンションした人も)のinboxにだけ送る
			const reached = index === 0 ? [...members, ...group.members.filter(member => member.isMentioned)] : members;
			const inboxes = new Map(reached.flatMap(({ inbox, isSharedInbox }) => inbox != null ? [[inbox, isSharedInbox] as const] : []));

			copies.push({
				index,
				recipientUris: members.map(member => member.uri).filter(uri => uri != null),
				inboxes: inboxes.size > 0 ? inboxes : group.inboxes,
				// 受け取る側は、返信先の人をいつも宛先に足す。返信先の人のサーバーへ分けて送るものを、どれも返信として渡すと、
				// その人に同じノートがいくつも見えて、通知もその数だけ届いてしまう。返信として渡すのは、元のノートだけにする
				omitsReplyTarget: index > 0 && hasReplyTarget,
			});
		}
	}

	return copies;
}

/**
 * ノートやアクティビティのURIを、その組に渡すもののURIにする(元のノートはそのまま。分けて送るものには、番号を付ける)。
 * 受け取った人の返信・リアクション・投票は、番号の付いたURIあてに届くが、このサーバーでは元のノートあてとして扱われる
 * (ApDbResolverService.parseUri は、URIのパスだけを見る)
 */
export function mutualOnlyCopyUri(uri: string, copy: Pick<MutualOnlyCopy, 'index'>): string {
	return copy.index === 0 ? uri : `${uri}?audience=${copy.index}`;
}

/**
 * ActivityPub のノートを、その組に渡すものにする
 *
 * @param apNote ApRendererService.renderNote で作ったもの(宛先には、本文でメンションした人と返信先の人だけが書いてある)
 */
export function addressMutualOnlyNote(apNote: IPost, copy: MutualOnlyCopy): IPost & { to: string[] } {
	if (copy.index === 0) {
		return { ...apNote, to: unique([...getApIds(apNote.to), ...copy.recipientUris]) };
	}

	return {
		...apNote,
		id: mutualOnlyCopyUri(getApId(apNote), copy),
		to: copy.recipientUris,
		// メンションした人には、元のノートが届いている。メンションのタグを残すと、その人に同じノートがいくつも見えてしまうサーバーがある
		tag: toArray(apNote.tag).filter(tag => !isMention(tag)),
		inReplyTo: copy.omitsReplyTarget ? null : apNote.inReplyTo,
	};
}
