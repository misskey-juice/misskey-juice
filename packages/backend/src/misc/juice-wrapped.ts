/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// JUICE: 「JUICE Wrapped」(1年のふりかえり)の計算。DBから読む所は JuiceWrappedService にある

/** 最初の年。これより前の年の分は作らない */
export const JUICE_WRAPPED_FIRST_YEAR = 2026;

/** 名前などを出す所で、ミュートなどで外れる人がいても足りるように、多めに残しておく人数 */
const PARTNERS_TO_KEEP = 30;
const TOP_NOTES_TO_KEEP = 10;
const TOP_ITEMS = 10;

const MINUTE = 1000 * 60;
const HOUR = MINUTE * 60;
const DAY = HOUR * 24;

/**
 * タイムゾーンの名前を確かめる。使えない名前ならnull
 */
export function normalizeTimeZone(timeZone: string): string | null {
	try {
		return new Intl.DateTimeFormat('en-US', { timeZone }).resolvedOptions().timeZone;
	} catch {
		return null;
	}
}

/** その時刻の、UTCとの差(ミリ秒)を返す関数を作る */
function createOffsetGetter(timeZone: string): (time: number) => number {
	const format = new Intl.DateTimeFormat('en-US', {
		timeZone,
		calendar: 'gregory',
		numberingSystem: 'latn',
		hourCycle: 'h23',
		year: 'numeric',
		month: 'numeric',
		day: 'numeric',
		hour: 'numeric',
		minute: 'numeric',
		second: 'numeric',
	});

	return time => {
		const parts: Record<string, number> = {};
		for (const { type, value } of format.formatToParts(time)) {
			parts[type] = Number(value);
		}
		const local = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
		return local - Math.floor(time / 1000) * 1000;
	};
}

/**
 * いま見られる、いちばん新しい年。12月になったらその年の分を(途中経過として)見られる。それまでは前の年の分
 */
export function latestJuiceWrappedYear(now: number, timeZone: string): number {
	const local = new Date(now + createOffsetGetter(timeZone)(now));
	return local.getUTCMonth() === 11 ? local.getUTCFullYear() : local.getUTCFullYear() - 1;
}

/**
 * ある年の、あるタイムゾーンでの暦。時刻が、その年の何日目の何時かを調べる
 */
export class JuiceWrappedCalendar {
	/** その年の1月1日の0時 */
	public readonly start: number;
	/** 次の年の1月1日の0時 */
	public readonly end: number;
	public readonly daysInYear: number;

	private readonly localStart: number;
	/** UTCとの差が変わる所(夏時間など)で区切ったもの。時刻のたびにIntlで調べると、投稿が多い人のときに遅いため */
	private readonly offsets: { until: number; offset: number; }[] = [];

	constructor(year: number, timeZone: string) {
		const getOffset = createOffsetGetter(timeZone);

		const toUtc = (local: number): number => {
			const guess = local - getOffset(local);
			return local - getOffset(guess);
		};

		this.localStart = Date.UTC(year, 0, 1);
		this.start = toUtc(this.localStart);
		this.end = toUtc(Date.UTC(year + 1, 0, 1));
		this.daysInYear = Math.round((Date.UTC(year + 1, 0, 1) - this.localStart) / DAY);

		let time = this.start;
		let offset = getOffset(time);
		while (time < this.end) {
			const next = Math.min(time + DAY, this.end);
			if (getOffset(next) === offset) {
				time = next;
				continue;
			}

			// 変わった所を、1分の細かさで探す
			let before = Math.floor(time / MINUTE);
			let after = Math.ceil(next / MINUTE);
			while (after - before > 1) {
				const middle = Math.floor((before + after) / 2);
				if (getOffset(middle * MINUTE) === offset) {
					before = middle;
				} else {
					after = middle;
				}
			}

			this.offsets.push({ until: after * MINUTE, offset });
			time = after * MINUTE;
			offset = getOffset(time);
		}
		this.offsets.push({ until: Infinity, offset });
	}

	/** その年の外の時刻ならnull。日は0から、曜日は日曜日が0 */
	public locate(time: number): { day: number; hour: number; weekday: number; } | null {
		if (time < this.start || time >= this.end) return null;

		const local = time + this.offsets.find(x => time < x.until)!.offset;
		return {
			day: Math.floor((local - this.localStart) / DAY),
			hour: new Date(local).getUTCHours(),
			weekday: new Date(local).getUTCDay(),
		};
	}
}

export type JuiceWrappedCount = { name: string; count: number; };

class Counter {
	private readonly counts = new Map<string, number>();

	public add(name: string, count = 1): void {
		this.counts.set(name, (this.counts.get(name) ?? 0) + count);
	}

	/** 多い順。同じ数なら名前の順(見るたびに順番が変わらないように) */
	public top(limit = TOP_ITEMS): JuiceWrappedCount[] {
		return Array.from(this.counts, ([name, count]) => ({ name, count }))
			.filter(x => x.count > 0)
			.sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : 1))
			.slice(0, limit);
	}

	public total(): number {
		let total = 0;
		for (const count of this.counts.values()) total += count;
		return total;
	}
}

/** 相手ごとの、やりとりの数。To は自分から相手へ、From は相手から自分へ */
export type JuiceWrappedPartner = {
	userId: string;
	repliesTo: number;
	repliesFrom: number;
	renotesTo: number;
	reactionsTo: number;
	reactionsFrom: number;
};

/**
 * よくやりとりした人の順番を決める点数。会話(返信)を、リアクションより重く数える。
 * 片方がリアクションを送っただけの相手は、やりとりした人には入れない(0点)
 */
export function scoreJuiceWrappedCompanion(partner: JuiceWrappedPartner): number {
	const replies = partner.repliesTo + partner.repliesFrom;
	if (replies === 0 && (partner.reactionsTo === 0 || partner.reactionsFrom === 0)) return 0;
	return replies * 3 + partner.renotesTo * 2 + partner.reactionsTo + partner.reactionsFrom;
}

/** 点数の高い順。0点の人は入れない */
export function rankJuiceWrappedPartners(partners: JuiceWrappedPartner[], score: (partner: JuiceWrappedPartner) => number, limit: number): JuiceWrappedPartner[] {
	return partners
		.map(partner => ({ partner, score: score(partner) }))
		.filter(x => x.score > 0)
		.sort((a, b) => b.score - a.score || (a.partner.userId < b.partner.userId ? -1 : 1))
		.slice(0, limit)
		.map(x => x.partner);
}

/**
 * 「連合用のハッシュタグ」を設定したチャンネルで、本文の最後に自動で付いたタグ(NoteCreateServiceを参照)の分を引く。
 * 自分で書いたものではないので、文字数にも、よく使ったハッシュタグにも入れない
 * @param autoTag そのチャンネルで、いま付くタグ(正規化したもの)
 * @param prefix 自動で付くタグの、前に付ける文字(正規化したもの)。チャンネルの設定を変える前に付いたタグも見分けるため
 */
export function withoutChannelFederationTag(note: { textLength: number | null; tags: string[]; }, autoTag: string | null, prefix: string): { textLength: number | null; tags: string[]; } {
	const [first, ...rest] = note.tags; // 自動で付くタグは、いつも先頭にある
	if (first == null || !(first === autoTag || (prefix !== '' && first.startsWith(prefix)))) return note;

	return {
		tags: rest,
		// 空行と#とタグの分。本文が何もないときは空行が付かないので、0より小さくしない
		textLength: note.textLength != null ? Math.max(0, note.textLength - first.length - 3) : null,
	};
}

/** 集計に使うノートの情報。本文は読まず、文字数だけを使う */
export type JuiceWrappedNote = {
	id: string;
	createdAt: number;
	/** 本文がなければnull */
	textLength: number | null;
	hasCw: boolean;
	replyId: string | null;
	replyUserId: string | null;
	renoteId: string | null;
	renoteUserId: string | null;
	fileCount: number;
	hasPoll: boolean;
	isNovel: boolean;
	/** ダイレクト(「相互のみ」は含めない) */
	isDirect: boolean;
	channelId: string | null;
	tags: string[];
	emojis: string[];
	/** 古い書き方の絵文字は、直してから渡す */
	reactions: Record<string, number>;
	reactionAndUserPairCache: string[];
	renoteCount: number;
	repliesCount: number;
};

export type JuiceWrappedAggregate = {
	aggregatedAt: number;
	notes: {
		total: number;
		originals: number;
		replies: number;
		quotes: number;
		renotes: number;
		characters: number;
		/** ファイルを付けたノート */
		withFiles: number;
		polls: number;
		novels: number;
	};
	days: number[];
	hours: number[];
	weekdays: number[];
	reactionsReceived: { total: number; top: JuiceWrappedCount[]; };
	reactionsGiven: { total: number; top: JuiceWrappedCount[]; };
	repliesReceived: number;
	renotesReceived: number;
	topNoteIds: string[];
	partners: JuiceWrappedPartner[];
	hashtags: JuiceWrappedCount[];
	emojis: JuiceWrappedCount[];
	channels: JuiceWrappedCount[];
	newFollowers: number;
	loginDays: number;
};

/**
 * 自分のノートを1つずつ渡して、1年分の数をまとめる
 */
export class JuiceWrappedAggregator {
	private readonly notes: JuiceWrappedAggregate['notes'] = {
		total: 0, originals: 0, replies: 0, quotes: 0, renotes: 0, characters: 0, withFiles: 0, polls: 0, novels: 0,
	};
	private readonly days: number[];
	private readonly hours: number[] = Array.from({ length: 24 }, () => 0);
	private readonly weekdays: number[] = Array.from({ length: 7 }, () => 0);
	private readonly reactionsReceived = new Counter();
	private readonly reactionsGiven = new Counter();
	private readonly hashtags = new Counter();
	private readonly emojis = new Counter();
	private readonly channels = new Counter();
	private readonly partners = new Map<string, JuiceWrappedPartner>();
	private topNotes: { id: string; reactions: number; renotes: number; }[] = [];
	private repliesReceived = 0;
	private renotesReceived = 0;

	/** 返信が付いたノート(だれから何件かを、あとで調べるため) */
	public readonly repliedNoteIds: string[] = [];
	/** リアクションした人が、ノートに控えてある分(reactionAndUserPairCache)だけでは足りないノート */
	public readonly manyReactionsNoteIds: string[] = [];

	constructor(
		private readonly userId: string,
		private readonly calendar: JuiceWrappedCalendar,
	) {
		this.days = Array.from({ length: calendar.daysInYear }, () => 0);
	}

	private partner(userId: string): JuiceWrappedPartner {
		let partner = this.partners.get(userId);
		if (partner == null) {
			partner = { userId, repliesTo: 0, repliesFrom: 0, renotesTo: 0, reactionsTo: 0, reactionsFrom: 0 };
			this.partners.set(userId, partner);
		}
		return partner;
	}

	private addToPartner(userId: string | null, key: Exclude<keyof JuiceWrappedPartner, 'userId'>, count = 1): void {
		if (userId == null || userId === this.userId) return;
		this.partner(userId)[key] += count;
	}

	public addNote(note: JuiceWrappedNote): void {
		const at = this.calendar.locate(note.createdAt);
		if (at == null) return;

		this.notes.total++;
		this.days[at.day]++;
		this.hours[at.hour]++;
		this.weekdays[at.weekday]++;

		// NOTE: misc/is-renote.ts の isRenote・isQuote と同じ見分け方
		const isPureRenote = note.renoteId != null
			&& note.textLength == null && !note.hasCw && note.replyId == null && !note.hasPoll && note.fileCount === 0;

		if (note.renoteId != null) this.addToPartner(note.renoteUserId, 'renotesTo');

		if (isPureRenote) {
			this.notes.renotes++;
			return;
		}

		if (note.replyId != null) {
			this.notes.replies++;
			this.addToPartner(note.replyUserId, 'repliesTo');
		} else if (note.renoteId != null) {
			this.notes.quotes++;
		} else {
			this.notes.originals++;
		}

		this.notes.characters += note.textLength ?? 0;
		if (note.fileCount > 0) this.notes.withFiles++;
		if (note.hasPoll) this.notes.polls++;
		if (note.isNovel) this.notes.novels++;
		if (note.channelId != null) this.channels.add(note.channelId);
		for (const tag of note.tags) this.hashtags.add(tag);
		for (const emoji of note.emojis) this.emojis.add(emoji);

		let reactions = 0;
		for (const [reaction, count] of Object.entries(note.reactions)) {
			if (count <= 0) continue;
			reactions += count;
			this.reactionsReceived.add(reaction, count);
		}
		this.renotesReceived += note.renoteCount;

		if (reactions > note.reactionAndUserPairCache.length) {
			this.manyReactionsNoteIds.push(note.id);
		} else {
			for (const pair of note.reactionAndUserPairCache) {
				this.addToPartner(pair.split('/')[0], 'reactionsFrom');
			}
		}

		if (note.repliesCount > 0) this.repliedNoteIds.push(note.id);

		if (reactions > 0 && !note.isDirect) {
			this.topNotes.push({ id: note.id, reactions, renotes: note.renoteCount });
			// ためすぎないように、ときどき減らす
			if (this.topNotes.length > 1000) this.topNotes = this.sortTopNotes();
		}
	}

	/** リアクションの多い順。同じ数なら、リノートの多い順、新しい順 */
	private sortTopNotes(): typeof this.topNotes {
		return this.topNotes
			.sort((a, b) => b.reactions - a.reactions || b.renotes - a.renotes || (a.id < b.id ? 1 : -1))
			.slice(0, TOP_NOTES_TO_KEEP);
	}

	/** 自分のノートにリアクションした人 */
	public addReactor(userId: string, count: number): void {
		this.addToPartner(userId, 'reactionsFrom', count);
	}

	/** 自分のノートに返信した人 */
	public addReplier(userId: string, count: number): void {
		if (userId === this.userId) return;
		this.repliesReceived += count;
		this.addToPartner(userId, 'repliesFrom', count);
	}

	/** 自分が送ったリアクション */
	public addGivenReaction(reaction: string, count: number): void {
		this.reactionsGiven.add(reaction, count);
	}

	/** 自分がリアクションした相手 */
	public addReacted(userId: string, count: number): void {
		this.addToPartner(userId, 'reactionsTo', count);
	}

	public finish(others: Pick<JuiceWrappedAggregate, 'aggregatedAt' | 'newFollowers' | 'loginDays'>): JuiceWrappedAggregate {
		const partners = Array.from(this.partners.values());

		return {
			...others,
			notes: this.notes,
			days: this.days,
			hours: this.hours,
			weekdays: this.weekdays,
			reactionsReceived: { total: this.reactionsReceived.total(), top: this.reactionsReceived.top() },
			reactionsGiven: { total: this.reactionsGiven.total(), top: this.reactionsGiven.top() },
			repliesReceived: this.repliesReceived,
			renotesReceived: this.renotesReceived,
			topNoteIds: this.sortTopNotes().map(x => x.id),
			partners: Array.from(new Set([
				...rankJuiceWrappedPartners(partners, scoreJuiceWrappedCompanion, PARTNERS_TO_KEEP),
				...rankJuiceWrappedPartners(partners, x => x.reactionsTo, PARTNERS_TO_KEEP),
				...rankJuiceWrappedPartners(partners, x => x.reactionsFrom, PARTNERS_TO_KEEP),
			])),
			hashtags: this.hashtags.top(),
			emojis: this.emojis.top(),
			channels: this.channels.top(),
		};
	}
}
