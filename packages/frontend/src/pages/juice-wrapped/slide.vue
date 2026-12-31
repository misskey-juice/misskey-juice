<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<!-- JUICE: 「JUICE Wrapped」のスライド1枚 -->
<template>
<div :class="$style.root" :style="{ '--jw-bg': palette.bg, '--jw-ink': palette.ink, '--jw-juice': palette.juice, '--jw-soft': palette.soft }">
	<MkJuiceSlice v-if="type === 'cover'" :class="$style.coverSlice" aria-hidden="true"/>

	<div :class="$style.progress" role="img" :aria-label="i18n.tsx._juiceWrapped.slideNumber({ n: index + 1, total })">
		<span v-for="i in total" :key="i" :class="[$style.segment, { [$style.segmentDone]: i <= index + 1 }]"></span>
	</div>
	<div v-if="type !== 'cover'" :class="$style.brand">{{ JUICE_WRAPPED_NAME }} {{ data.year }}</div>

	<div v-if="type === 'cover'" :class="$style.body">
		<div>
			<div :class="$style.coverTitle">{{ JUICE_WRAPPED_NAME }}</div>
			<div :class="$style.coverYear" role="img" :aria-label="String(data.year)">
				<XNumber :text="String(data.year).slice(0, 2)"/>
				<XNumber :text="String(data.year).slice(2)"/>
			</div>
		</div>
		<h2 :class="$style.lead">{{ i18n.ts._juiceWrapped.coverLead }}</h2>
		<div :class="$style.coverFoot">
			<div>
				<div>{{ addBreakHints(i18n.ts._juiceWrapped.onlyYou) }}</div>
				<div v-if="!data.isYearOver">{{ addBreakHints(i18n.tsx._juiceWrapped.inProgress({ date: formatDate(data.aggregatedAt) })) }}</div>
			</div>
			<button class="_button" :class="[$style.button, $style.primary]" @click="emit('next')">{{ i18n.ts._juiceWrapped.start }}</button>
		</div>
	</div>

	<div v-else-if="type === 'notes'" :class="$style.body">
		<div>
			<h2 :class="$style.lead">{{ i18n.tsx._juiceWrapped.notes({ year: data.year }) }}</h2>
			<div :class="$style.numberRow">
				<XNumber :text="strawText(data.notes.total)"/>
				<div :class="$style.unit">{{ notesUnit(data.notes.total) }}</div>
			</div>
		</div>
		<div>
			<div :class="$style.stack" aria-hidden="true">
				<span v-for="kind in noteKinds" :key="kind.label" :class="$style.stackItem" :style="{ flexGrow: kind.count, background: kind.color }"></span>
			</div>
			<div v-for="kind in noteKinds" :key="kind.label" :class="$style.legendRow">
				<span :class="$style.dot" :style="{ background: kind.color }"></span>
				<span>{{ kind.label }}</span>
				<b :class="$style.count">{{ number(kind.count) }}</b>
			</div>
		</div>
		<div v-if="noteExtras.length > 0" :class="$style.extras">
			<div v-for="extra in noteExtras" :key="extra.label" :class="$style.extra">
				<b :class="$style.extraCount">{{ number(extra.count) }}</b>
				<span>{{ extra.label }}</span>
			</div>
		</div>
		<div v-if="data.notes.characters > 0" :class="$style.sentence">
			<div>{{ addBreakHints(i18n.tsx._juiceWrapped.characters({ n: number(data.notes.characters) })) }}</div>
			<div v-if="pages != null">{{ addBreakHints(i18n.tsx._juiceWrapped._pages[pages === 1 ? 'one' : 'other']({ n: number(pages) })) }}</div>
		</div>
	</div>

	<div v-else-if="type === 'days'" :class="$style.body">
		<div>
			<h2 :class="$style.lead">{{ i18n.ts._juiceWrapped.days }}</h2>
			<div :class="$style.numberRow">
				<XNumber :text="strawText(postedDays)"/>
				<div :class="$style.unit">{{ daysUnit(postedDays) }}</div>
			</div>
		</div>
		<svg :viewBox="`0 0 ${CALENDAR_WIDTH} ${CALENDAR_HEIGHT}`" :class="$style.calendar" aria-hidden="true">
			<text v-for="label in calendarLabels" :key="label.month" x="0" :y="label.y" :class="$style.calendarLabel">{{ formatMonth(label.month) }}</text>
			<g v-for="(days, month) in calendar" :key="month" :class="$style.calendarMonth" :style="{ '--i': month }">
				<circle v-for="day in days" :key="day.x" :cx="day.x" :cy="day.y" :r="day.radius" :class="day.count > 0 ? $style.calendarDay : $style.calendarEmpty"/>
			</g>
		</svg>
		<div :class="$style.facts">
			<div v-if="streak != null" :class="$style.fact">
				<span>{{ i18n.ts._juiceWrapped.longestStreak }}</span>
				<span><b :class="$style.factValue">{{ formatDays(streak.length) }}</b><small v-if="streak.length > 1" :class="$style.factDetail">{{ formatDayRange(data.year, streak.from, streak.to) }}</small></span>
			</div>
			<div v-if="busiestDay != null" :class="$style.fact">
				<span>{{ i18n.ts._juiceWrapped.busiestDay }}</span>
				<span><b :class="$style.factValue">{{ formatDay(data.year, busiestDay) }}</b><small :class="$style.factDetail">{{ formatNotes(data.days[busiestDay]) }}</small></span>
			</div>
			<div v-if="data.loginDays > 0" :class="$style.fact">
				<span>{{ i18n.ts._juiceWrapped.loginDays }}</span>
				<b :class="$style.factValue">{{ formatDays(data.loginDays) }}</b>
			</div>
		</div>
	</div>

	<div v-else-if="type === 'hours'" :class="$style.body">
		<div>
			<h2 :class="$style.lead">{{ i18n.ts._juiceWrapped.hours }}</h2>
			<div :class="$style.numberRow">
				<div v-if="peakHour.before !== ''" :class="$style.unit">{{ peakHour.before }}</div>
				<XNumber :text="peakHour.value"/>
				<div v-if="peakHour.after !== ''" :class="$style.unit">{{ peakHour.after }}</div>
			</div>
		</div>
		<MkJuiceSlice :hours="data.hours" :labels="true" :class="$style.clock" aria-hidden="true"/>
		<div :class="$style.weekdays">
			<div v-for="(count, i) in data.weekdays" :key="i" role="img" :aria-label="`${weekdayNames[i]} ${formatNotes(count)}`" :class="[$style.weekday, { [$style.weekdayPeak]: i === peakWeekday }]">
				<span :class="$style.weekdayBar" :style="{ height: `${(count / data.weekdays[peakWeekday]) * 3.2}em`, '--i': i }" aria-hidden="true"></span>
				<span>{{ weekdayNames[i] }}</span>
			</div>
		</div>
	</div>

	<div v-else-if="type === 'reactionsReceived' || type === 'reactionsGiven'" :class="$style.body">
		<div>
			<h2 :class="$style.lead">{{ type === 'reactionsReceived' ? i18n.ts._juiceWrapped.reactionsReceived : i18n.ts._juiceWrapped.reactionsGiven }}</h2>
			<div :class="$style.numberRow"><XNumber :text="strawText(reactions.total)"/></div>
		</div>
		<div v-if="type === 'reactionsReceived'" :class="$style.bubbles">
			<div
				v-for="({ name, count, size }, i) in reactionBubbles"
				:key="name"
				:class="$style.bubble"
				:style="{ '--size': size, '--i': i }"
			>
				<MkReactionIcon :reaction="name" :emojiUrl="data.reactionEmojis[name.slice(1, -1)]" :class="$style.bubbleEmoji"/>
				<b :class="$style.bubbleCount">{{ number(count) }}</b>
			</div>
		</div>
		<div v-else :class="$style.bars">
			<div v-for="({ name, count }, i) in reactions.top.slice(0, 5)" :key="name" :class="$style.barRow">
				<span :class="$style.barEmoji"><MkReactionIcon :reaction="name" :emojiUrl="data.reactionEmojis[name.slice(1, -1)]"/></span>
				<span :class="$style.bar" :style="{ '--ratio': count / reactions.top[0].count, '--i': i }" aria-hidden="true"></span>
				<b :class="$style.count">{{ number(count) }}</b>
			</div>
		</div>
		<div v-if="reactions.users.length > 0">
			<div :class="$style.sub">{{ type === 'reactionsReceived' ? i18n.ts._juiceWrapped.topSenders : i18n.ts._juiceWrapped.topReceivers }}</div>
			<div :class="$style.people">
				<div v-for="{ user, count } in reactions.users" :key="user.id" :class="$style.person">
					<MkAvatar :user="user" :class="$style.personAvatar"/>
					<div :class="$style.personName"><MkUserName :user="user"/></div>
					<b :class="$style.count">{{ number(count) }}</b>
				</div>
			</div>
		</div>
	</div>

	<div v-else-if="type === 'topNotes'" :class="$style.body">
		<div>
			<h2 :class="$style.lead">{{ i18n.ts._juiceWrapped.topNotes }}</h2>
			<div :class="$style.bestNote">
				<div v-if="bestNote.text !== ''" :class="$style.bestNoteText">
					<Mfm :text="bestNote.text" :plain="true" :nowrap="false" :author="bestNote.note.user" :emojiUrls="bestNote.note.emojis"/>
				</div>
				<img v-if="bestNote.thumbnail != null" :src="bestNote.thumbnail" alt="" decoding="async" draggable="false" :class="$style.bestNoteImage"/>
				<div :class="$style.bestNoteFoot">
					<MkReactionIcon v-for="reaction in bestNote.reactions" :key="reaction" :reaction="reaction" :emojiUrl="bestNote.note.reactionEmojis[reaction.slice(1, -1)]"/>
					<b :class="$style.count">{{ number(bestNote.note.reactionCount) }}</b>
					<span :class="$style.bestNoteDate">{{ formatDate(bestNote.note.createdAt) }}</span>
				</div>
				<MkA :to="notePage(bestNote.note)" :class="$style.bestNoteLink"><span>{{ i18n.ts._juiceWrapped.openNote }}</span><i class="ti ti-chevron-right"></i></MkA>
			</div>
		</div>
		<div v-if="otherNotes.length > 0" :class="$style.otherNotes">
			<div v-for="({ note, text }, i) in otherNotes" :key="note.id" :class="$style.otherNote">
				<b :class="$style.rank">{{ i + 2 }}</b>
				<span :class="$style.otherNoteText"><Mfm :text="text" :plain="true" :nowrap="false" :author="note.user" :emojiUrls="note.emojis"/></span>
				<b :class="$style.count">{{ number(note.reactionCount) }}</b>
			</div>
		</div>
		<div :class="$style.facts">
			<div v-for="fact in receivedFacts" :key="fact.label" :class="$style.fact">
				<span>{{ fact.label }}</span>
				<b :class="$style.factValue">{{ number(fact.count) }}</b>
			</div>
		</div>
	</div>

	<div v-else-if="type === 'companions'" :class="$style.body">
		<h2 :class="$style.lead">{{ i18n.ts._juiceWrapped.companions }}</h2>
		<div :class="$style.bestFriend">
			<MkAvatar :user="data.companions[0].user" :class="$style.bestFriendAvatar"/>
			<div :class="$style.bestFriendName"><MkUserName :user="data.companions[0].user"/></div>
			<div>{{ companionDetail(data.companions[0]) }}</div>
		</div>
		<div v-if="data.companions.length > 1" :class="$style.friends">
			<div v-for="(companion, i) in data.companions.slice(1)" :key="companion.user.id" :class="$style.friend">
				<b :class="$style.rank">{{ i + 2 }}</b>
				<MkAvatar :user="companion.user" :class="$style.friendAvatar"/>
				<div :class="$style.friendText">
					<div :class="$style.friendName"><MkUserName :user="companion.user"/></div>
					<div :class="$style.friendDetail">{{ companionDetail(companion) }}</div>
				</div>
			</div>
		</div>
	</div>

	<div v-else-if="type === 'favorites'" :class="$style.body">
		<h2 :class="$style.lead">{{ i18n.ts._juiceWrapped.favorites }}</h2>
		<div v-if="data.hashtags.length > 0">
			<div :class="$style.favoriteLabel">{{ i18n.ts.hashtags }}</div>
			<div :class="$style.hashtags">
				<div v-for="({ name }, i) in data.hashtags.slice(0, 5)" :key="name" :class="$style.hashtag" :style="{ fontSize: `${[3, 2.2, 1.7, 1.4, 1.4][i]}em` }">#{{ name }}</div>
			</div>
		</div>
		<div v-if="data.emojis.length > 0">
			<div :class="$style.favoriteLabel">{{ i18n.ts.customEmojis }}</div>
			<div :class="$style.emojis">
				<MkCustomEmoji v-for="{ name } in data.emojis.slice(0, 8)" :key="name" :name="name" :normal="true"/>
			</div>
		</div>
		<div v-if="data.channels.length > 0">
			<div :class="$style.favoriteLabel">{{ i18n.ts.channel }}</div>
			<div v-for="channel in data.channels" :key="channel.id" :class="$style.channel">
				<span :class="$style.channelName">{{ channel.name }}</span>
				<b :class="$style.count">{{ number(channel.count) }}</b>
			</div>
		</div>
	</div>

	<div v-else-if="type === 'flavor'" :class="$style.body">
		<div>
			<h2 :class="$style.lead">{{ i18n.tsx._juiceWrapped.flavor({ year: data.year }) }}</h2>
			<div :class="$style.flavorName">
				<div v-for="line in formatFlavorLines(flavor)" :key="line">{{ line }}</div>
			</div>
		</div>
		<div :class="$style.flavorChart">
			<XGlass :recipe="flavor.recipe" :hours="data.hours" :class="$style.glass"/>
			<div :class="$style.recipe">
				<!-- グラスの中と同じ、上からの順 -->
				<div v-for="{ ingredient, ratio } in [...flavor.recipe].reverse()" :key="ingredient" :class="$style.recipeItem">
					<span :class="[$style.dot, $style.recipeDot]" :style="{ background: juiceWrappedIngredientColors[ingredient] }"></span>
					<span>{{ i18n.ts._juiceWrapped._ingredients[ingredient] }}</span>
					<b :class="$style.count">{{ percentFormat.format(ratio) }}</b>
				</div>
			</div>
		</div>
		<div>
			<div :class="$style.sentence">{{ addBreakHints(i18n.ts._juiceWrapped._fruitReasons[flavor.fruit]) }}</div>
			<div v-if="flavor.percent != null" :class="$style.stampRow">
				<b :class="$style.stamp">{{ i18n.tsx._juiceWrapped.percent({ n: flavor.percent }) }}</b>
				<span>{{ i18n.ts._juiceWrapped.percentDescription }}</span>
			</div>
		</div>
	</div>

	<div v-else-if="type === 'summary'" :class="$style.body">
		<h2 :class="$style.lead">{{ i18n.tsx._juiceWrapped.summary({ year: data.year }) }}</h2>
		<div :class="$style.picture">
			<img v-if="image != null" :src="image.url" :alt="image.alt" draggable="false" :class="$style.pictureImage"/>
			<div v-else-if="image === null">{{ i18n.ts._juiceWrapped.imageFailed }}</div>
			<MkLoading v-else :inline="true"/>
		</div>
		<div :class="$style.actions">
			<template v-if="image != null">
				<button class="_button" :class="[$style.button, $style.primary, $style.wide]" @click="emit('attach')"><i class="ti ti-pencil"></i> {{ i18n.ts._juiceWrapped.attachToNote }}</button>
				<a :href="image.url" :download="image.file.name" :class="$style.button"><i class="ti ti-download"></i> {{ i18n.ts._juiceWrapped.saveImage }}</a>
				<button v-if="canShare" class="_button" :class="$style.button" @click="emit('share')"><i class="ti ti-share"></i> {{ i18n.ts.share }}</button>
			</template>
			<button class="_button" :class="[$style.button, { [$style.wide]: image == null || canShare }]" @click="emit('restart')"><i class="ti ti-player-skip-back"></i> {{ i18n.ts._juiceWrapped.restart }}</button>
		</div>
	</div>
</div>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import type * as Misskey from 'misskey-js';
import type { JuiceWrappedImage } from './image.js';
import type { JuiceWrappedData, JuiceWrappedFlavor, JuiceWrappedSlideType } from '@/utility/juice-wrapped.js';
import { lang } from '@@/js/config.js';
import { notePage } from '@@/js/note.js';
import XGlass from './glass.vue';
import XNumber from './number.vue';
import {
	daysUnit,
	formatDate,
	formatDay,
	formatDayRange,
	formatDays,
	formatFlavorLines,
	formatMonth,
	formatNotes,
	notesUnit,
	percentFormat,
	splitHour,
	strawText,
	weekdayNames,
} from './text.js';
import MkJuiceSlice from '@/components/MkJuiceSlice.vue';
import MkReactionIcon from '@/components/MkReactionIcon.vue';
import number from '@/filters/number.js';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';
import { getNoteSummary } from '@/utility/get-note-summary.js';
import {
	addBreakHints,
	getJuiceWrappedPages,
	getJuiceWrappedPalette,
	getLongestStreak,
	getPeakIndex,
	JUICE_WRAPPED_NAME,
	juiceWrappedIngredientColors,
} from '@/utility/juice-wrapped.js';
import { CALENDAR_HEIGHT, CALENDAR_WIDTH, calendarLabels, layoutCalendar } from '@/utility/juice-wrapped-shapes.js';

const props = defineProps<{
	type: JuiceWrappedSlideType;
	index: number;
	total: number;
	data: JuiceWrappedData;
	flavor: JuiceWrappedFlavor;
	/** まとめの画像。作っている間はundefined、作れなかったらnull */
	image: JuiceWrappedImage | null | undefined;
	canShare: boolean;
}>();

const emit = defineEmits<{
	(ev: 'next'): void;
	(ev: 'restart'): void;
	(ev: 'attach'): void;
	(ev: 'share'): void;
}>();

const palette = computed(() => getJuiceWrappedPalette(props.type, props.flavor.fruit));

//#region ノート
const noteKinds = computed(() => [
	{ label: i18n.ts._juiceWrapped.original, count: props.data.notes.originals, color: '#7a2e00' },
	{ label: i18n.ts._juiceWrapped.reply, count: props.data.notes.replies, color: '#c2560a' },
	{ label: i18n.ts._juiceWrapped.quote, count: props.data.notes.quotes, color: '#f08a24' },
	{ label: i18n.ts._juiceWrapped.renote, count: props.data.notes.renotes, color: '#fffbe8' },
].filter(kind => kind.count > 0));

const noteExtras = computed(() => [
	{ label: i18n.ts._juiceWrapped.withFiles, count: props.data.notes.withFiles },
	{ label: i18n.ts._juiceWrapped.polls, count: props.data.notes.polls },
	{ label: i18n.ts._juiceWrapped.novels, count: props.data.notes.novels },
].filter(extra => extra.count > 0));

const pages = computed(() => getJuiceWrappedPages(props.data.notes.characters, lang));
//#endregion

//#region 日と時間
const postedDays = computed(() => props.data.days.filter(count => count > 0).length);
const streak = computed(() => getLongestStreak(props.data.days));
const busiestDay = computed(() => getPeakIndex(props.data.days));
const calendar = computed(() => Object.values(Object.groupBy(layoutCalendar(props.data.year, props.data.days), day => day.month)));

const peakHour = computed(() => splitHour(getPeakIndex(props.data.hours) ?? 0));
const peakWeekday = computed(() => getPeakIndex(props.data.weekdays) ?? 0);
//#endregion

//#region リアクション
const reactions = computed(() => props.type === 'reactionsGiven' ? props.data.reactionsGiven : props.data.reactionsReceived);

// 丸の面積が、数に比例する。種類が少ないときも多いときも、合わせた広さは同じくらいにする
const reactionBubbles = computed(() => {
	const top = reactions.value.top.slice(0, 6);
	const total = top.reduce((sum, { count }) => sum + count, 0);
	return top.map(reaction => ({ ...reaction, size: Math.min(0.5, Math.max(0.14, 0.59 * Math.sqrt(reaction.count / total))) }));
});

const receivedFacts = computed(() => [
	{ label: i18n.ts._juiceWrapped.renotesReceived, count: props.data.renotesReceived },
	{ label: i18n.ts._juiceWrapped.repliesReceived, count: props.data.repliesReceived },
	{ label: i18n.ts._juiceWrapped.newFollowers, count: props.data.newFollowers },
].filter(fact => fact.count > 0));
//#endregion

//#region 反応が多かったノート
function toNoteView(note: Misskey.entities.Note) {
	const thumbnail = note.cw != null || prefer.s.dataSaver.media
		? null
		: note.files?.find(file => file.type.startsWith('image/') && !file.isSensitive)?.thumbnailUrl ?? null;
	return {
		note,
		thumbnail,
		text: getNoteSummary(note, { showFiles: thumbnail == null, showReply: false, showRenote: false }),
		reactions: Object.entries(note.reactions).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([reaction]) => reaction),
	};
}

const bestNote = computed(() => toNoteView(props.data.topNotes[0]));
// 1行ずつなので、画像があっても文字だけにする
const otherNotes = computed(() => props.data.topNotes.slice(1).map(note => ({
	note,
	text: getNoteSummary(note, { showReply: false, showRenote: false }),
})));
//#endregion

function companionDetail({ replies, reactions }: JuiceWrappedData['companions'][number]): string {
	return i18n.tsx._juiceWrapped.companionDetail({ replies: number(replies), reactions: number(reactions) });
}
</script>

<style lang="scss" module>
// 大きさは、カード(player.vueの.card)の幅と高さに合わせる(cqw・cqh)
.root {
	position: absolute;
	inset: 0;
	display: flex;
	flex-direction: column;
	overflow: clip;
	background: var(--jw-bg);
	color: var(--jw-ink);
	// 文字を大きくする設定にしていても、背の低い画面では、入り切る大きさにとどめる(標準の14pxよりは小さくしない)
	font-size: min(1em, max(14px, 2.9cqh));
	line-height: 1.5;
}

// 「1年で|した」のような、ことばの途中で折り返さない。空白と、addBreakHintsで印を入れた所で折り返す
.lead, .sentence, .coverFoot, .stampRow {
	text-wrap: balance;
	word-break: keep-all;
	overflow-wrap: anywhere;
}

.progress {
	position: relative;
	display: flex;
	gap: 4px;
	flex-shrink: 0;
	padding: 12px 18px 0;
}

.segment {
	flex: 1;
	height: 3px;
	border-radius: 999px;
	background: var(--jw-ink);
	opacity: 0.25;
}

.segmentDone {
	opacity: 1;
}

.brand {
	flex-shrink: 0;
	padding: 10px 24px 0;
	font-size: 0.85em;
	font-weight: bold;
	opacity: 0.8;
}

.body {
	position: relative;
	flex: 1;
	min-height: 0;
	box-sizing: border-box;
	display: flex;
	flex-direction: column;
	justify-content: space-between;
	gap: 16px;
	padding: 14px 24px 24px;
	overflow-x: clip;
	overflow-y: auto; // ふつうは入り切る。画面がとても低いときだけ
	scrollbar-width: thin;
	scrollbar-color: color-mix(in srgb, var(--jw-ink) 45%, transparent) transparent;

	> * {
		flex-shrink: 0;
	}
}

.lead {
	margin: 0;
	font-size: 1.45em;
	font-weight: bold;
	line-height: 1.4;
	white-space: pre-line;
}

.sub {
	font-size: 0.95em;
}

.count {
	font-variant-numeric: tabular-nums;
}

.sentence {
	font-size: 1.1em;
	line-height: 1.6;
}

.numberRow {
	--numberHeight: min(104px, 17cqh);

	display: flex;
	align-items: flex-end;
	gap: 10px;
	margin: 10px 0 0 -5px;
}

.unit {
	flex-shrink: 0;
	padding-bottom: calc(var(--numberHeight) * 0.07);
	font-size: 1.8em;
	font-weight: bold;
	line-height: 1;
	white-space: nowrap;
}

//#region 表紙
.coverSlice {
	position: absolute;
	top: 22cqh;
	right: -34cqw;
	width: min(68cqw, 50cqh);
	animation: roll calc(var(--jw-motion) * 1.6s) cubic-bezier(0.2, 0.8, 0.3, 1) both;
}

@keyframes roll {
	from { transform: translateX(60%) rotate(200deg); }
	to { transform: rotate(18deg); }
}

.coverTitle {
	font-size: 2.1em;
	font-weight: bold;
	line-height: 1.2;
}

.coverYear {
	--numberHeight: min(196px, 25cqh, 46cqw);

	display: grid;
	gap: 6px;
	margin: 12px 0 0 -6px;
}

.coverFoot {
	display: grid;
	gap: 16px;
	font-size: 0.95em;
}
//#endregion

//#region ボタン
.button {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 6px;
	box-sizing: border-box;
	min-height: 44px;
	padding: 8px 14px;
	border: solid 2px var(--jw-ink);
	border-radius: 999px;
	color: var(--jw-ink);
	font-size: min(1rem, max(14px, 2.9cqh));
	font-weight: bold;
	line-height: 1.3;
	text-align: center;
	text-decoration: none;

	&:hover {
		background: color-mix(in srgb, var(--jw-ink) 12%, transparent);
	}

	&:focus-visible {
		outline: solid 2px var(--jw-ink);
		outline-offset: 2px;
	}
}

.primary, .primary:hover {
	background: var(--jw-ink);
	color: var(--jw-bg);
}

.primary:hover {
	opacity: 0.88;
}
//#endregion

//#region ノート
.stack {
	display: flex;
	gap: 3px;
	height: min(64px, 8cqh);
	margin-bottom: 16px;
	transform-origin: 0 50%;
	animation: stretch calc(var(--jw-motion) * 0.8s) cubic-bezier(0.3, 0.9, 0.4, 1) both;
	animation-delay: calc(var(--jw-motion) * 0.7s);
}

@keyframes stretch {
	from { transform: scaleX(0); }
	to { transform: none; }
}

.stackItem {
	flex-basis: 0;
	min-width: 6px;
	border-radius: 7px;
}

.legendRow {
	display: grid;
	grid-template-columns: 14px 1fr auto;
	gap: 10px;
	align-items: center;
	padding: 4px 0;
	font-size: 1.15em;
}

.dot {
	display: block;
	width: 14px;
	height: 14px;
	border-radius: 50%;
}

.extras {
	display: flex;
	gap: 8px;
}

.extra {
	flex: 1 1 auto;
	min-width: 0;
	display: grid;
	padding: 10px 12px;
	border-radius: 14px;
	background: var(--jw-soft);
	font-size: 0.9em;
	line-height: 1.35;
}

.extraCount {
	font-size: 1.5em;
	font-variant-numeric: tabular-nums;
}
//#endregion

//#region 日と時間
.calendar {
	display: block;
	width: 100%;
	max-height: 36cqh;
}

.calendarLabel {
	font-size: 11.5px;
	fill: var(--jw-ink);
	dominant-baseline: central;
}

.calendarMonth {
	animation: appear calc(var(--jw-motion) * 0.4s) both;
	animation-delay: calc(var(--jw-motion) * (0.6s + var(--i) * 0.07s));
}

@keyframes appear {
	from { opacity: 0; }
	to { opacity: 1; }
}

.calendarDay {
	fill: var(--jw-juice);
}

.calendarEmpty {
	fill: var(--jw-ink);
	opacity: 0.28;
}

.facts {
	display: grid;
	gap: 8px;
}

.fact {
	display: flex;
	align-items: baseline;
	justify-content: space-between;
	gap: 12px;
	font-size: 0.95em;
	text-align: right;

	// 幅が足りないときは、見出しではなく、値のほうを折り返す
	> :first-child {
		flex-shrink: 0;
		text-align: left;
	}
}

.factValue {
	font-size: 1.4em;
	font-variant-numeric: tabular-nums;
	white-space: nowrap;
}

.factDetail {
	margin-left: 8px;
	font-size: 0.95em;
	white-space: nowrap;
}

.clock {
	align-self: center;
	width: min(76cqw, 43cqh);
	animation: turn calc(var(--jw-motion) * 1.1s) cubic-bezier(0.2, 0.8, 0.3, 1) both;
	animation-delay: calc(var(--jw-motion) * 0.3s);
}

@keyframes turn {
	from { opacity: 0; transform: rotate(-120deg) scale(0.6); }
	to { opacity: 1; transform: none; }
}

.weekdays {
	display: flex;
	align-items: flex-end;
	gap: 6px;
}

.weekday {
	flex: 1;
	min-width: 0;
	display: grid;
	gap: 4px;
	font-size: 0.9em;
	text-align: center;
}

.weekdayPeak {
	font-weight: bold;
}

.weekdayBar {
	display: block;
	min-height: 3px;
	border-radius: 5px;
	background: var(--jw-soft);
	transform-origin: 50% 100%;
	animation: rise calc(var(--jw-motion) * 0.5s) cubic-bezier(0.3, 0.9, 0.4, 1) both;
	animation-delay: calc(var(--jw-motion) * (0.7s + var(--i) * 0.05s));

	.weekdayPeak > & {
		background: var(--jw-juice);
	}
}

@keyframes rise {
	from { transform: scaleY(0); }
	to { transform: none; }
}
//#endregion

//#region リアクション
.bubbles {
	flex: 1;
	display: flex;
	flex-wrap: wrap;
	align-content: center;
	align-items: center;
	justify-content: center;
	gap: 10px 12px;
}

.bubble {
	--diameter: min(calc(var(--size) * 100cqw), calc(var(--size) * 60cqh));

	position: relative;
	display: grid;
	place-items: center;
	width: var(--diameter);
	height: var(--diameter);
	border-radius: 50%;
	background: var(--jw-soft);
	// Unicodeの絵文字を端末の絵柄で出すときの大きさ
	font-size: calc(var(--diameter) * 0.48);
	line-height: 1;
	animation: pop calc(var(--jw-motion) * 0.5s) cubic-bezier(0.3, 1.5, 0.5, 1) both;
	animation-delay: calc(var(--jw-motion) * (0.6s + var(--i) * 0.08s));
}

@keyframes pop {
	from { transform: scale(0); }
	to { transform: none; }
}

img.bubbleEmoji {
	width: 66%;
	height: 58%;
	object-fit: contain;
}

.bubbleCount {
	position: absolute;
	right: -4px;
	bottom: -4px;
	padding: 2px 8px;
	border-radius: 999px;
	background: var(--jw-ink);
	color: var(--jw-bg);
	font-size: min(0.9rem, max(12.6px, 2.6cqh));
	font-variant-numeric: tabular-nums;
	line-height: 1.4;
}

.bars {
	display: grid;
	gap: 14px;
	font-size: 1.1em;
}

.barRow {
	display: grid;
	grid-template-columns: 2.4em minmax(0, auto) 1fr;
	align-items: center;
	gap: 12px;
}

.barEmoji {
	display: grid;
	place-items: center;
	height: 2em;
	font-size: 1.15em;
	line-height: 1;

	> img {
		width: 100%;
		height: 100%;
		object-fit: contain;
	}

	// Unicodeの絵文字を、端末の絵柄で出すとき
	> span {
		font-size: 1.6em;
	}
}

.bar {
	display: block;
	width: calc(var(--ratio) * 52cqw);
	min-width: 6px;
	height: 32px;
	border-radius: 4px 16px 16px 4px;
	background: var(--jw-juice);
	transform-origin: 0 50%;
	animation: stretch calc(var(--jw-motion) * 0.6s) cubic-bezier(0.3, 0.9, 0.4, 1) both;
	animation-delay: calc(var(--jw-motion) * (0.6s + var(--i) * 0.08s));
}

.people {
	display: flex;
	gap: 10px;
	margin-top: 10px;
}

.person {
	flex: 1 1 0;
	min-width: 0;
	max-width: 33%;
	font-size: 0.95em;
	line-height: 1.4;
	text-align: center;
}

.personAvatar {
	display: block;
	width: 52px;
	height: 52px;
	margin: 0 auto 6px;
}

.personName {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
//#endregion

//#region 反応が多かったノート
.bestNote {
	margin-top: 14px;
	padding: 16px 18px;
	border-radius: 18px;
	background: var(--jw-ink);
	color: var(--jw-bg);
}

.bestNoteText {
	display: -webkit-box;
	overflow: hidden;
	-webkit-box-orient: vertical;
	-webkit-line-clamp: 5;
	line-clamp: 5;
	font-size: 1.15em;
	line-height: 1.6;
	overflow-wrap: anywhere;
	white-space: pre-wrap;
}

.bestNoteImage {
	display: block;
	width: 100%;
	height: 22cqh;
	margin-top: 10px;
	border-radius: 10px;
	object-fit: cover;

	&:first-child {
		margin-top: 0;
	}
}

.bestNoteFoot {
	display: flex;
	align-items: center;
	gap: 6px;
	margin-top: 12px;
	font-size: 1.1em;

	> img {
		max-width: 4em;
		object-fit: contain;
	}
}

.bestNoteDate {
	margin-left: auto;
	font-size: 0.85em;
}

.bestNoteLink {
	display: inline-flex;
	align-items: center;
	gap: 2px;
	margin-top: 8px;
	padding: 4px 0;
	font-weight: bold;

	&:hover {
		text-decoration: none;
	}

	> span {
		text-decoration: underline;
		text-underline-offset: 3px;
	}
}

.otherNotes {
	display: grid;
	gap: 18px;
	font-size: 1.1em;
}

.otherNote {
	display: grid;
	grid-template-columns: 1.2em 1fr auto;
	gap: 12px;
	align-items: center;
	line-height: 1.5;
}

.rank {
	color: var(--jw-juice);
	font-size: 1.3em;
	line-height: 1;
}

.otherNoteText {
	display: -webkit-box;
	overflow: hidden;
	-webkit-box-orient: vertical;
	-webkit-line-clamp: 2;
	line-clamp: 2;
	overflow-wrap: anywhere;
}
//#endregion

//#region よくやりとりした人
.bestFriend {
	display: grid;
	grid-template-columns: minmax(0, 1fr);
	justify-items: center;
	gap: 4px;
	text-align: center;
}

.bestFriendAvatar {
	display: block;
	width: min(42cqw, 24cqh);
	height: min(42cqw, 24cqh);
	margin: 8px 0 14px;
	border-radius: 100%;
	box-shadow: 0 0 0 8px var(--jw-soft);
	animation: pop calc(var(--jw-motion) * 0.6s) cubic-bezier(0.3, 1.4, 0.5, 1) both;
	animation-delay: calc(var(--jw-motion) * 0.35s);
}

.bestFriendName {
	max-width: 100%;
	overflow: hidden;
	font-size: 1.7em;
	font-weight: bold;
	line-height: 1.4;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.friends {
	display: grid;
	grid-template-columns: minmax(0, 1fr);
	gap: 12px;
}

.friend {
	display: flex;
	align-items: center;
	gap: 12px;
}

.friendAvatar {
	flex-shrink: 0;
	display: block;
	width: 42px;
	height: 42px;
}

.friendText {
	flex: 1;
	min-width: 0;
	line-height: 1.4;
}

.friendName {
	overflow: hidden;
	font-size: 1.1em;
	font-weight: bold;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.friendDetail {
	font-size: 0.9em;
}
//#endregion

//#region よく使ったもの
.favoriteLabel {
	margin-bottom: 4px;
	color: var(--jw-juice);
	font-size: 0.95em;
}

.hashtag {
	display: -webkit-box;
	overflow: hidden;
	-webkit-box-orient: vertical;
	-webkit-line-clamp: 2;
	line-clamp: 2;
	font-weight: bold;
	line-height: 1.3;
	overflow-wrap: anywhere;
}

.emojis {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 12px 16px;
	font-size: 2.8em;
	line-height: 1.25;

	> img {
		max-width: 3em;
		object-fit: contain;
	}
}

.channel {
	display: flex;
	align-items: baseline;
	justify-content: space-between;
	gap: 12px;
	padding: 2px 0;
}

.channelName {
	overflow: hidden;
	font-size: 1.25em;
	font-weight: bold;
	text-overflow: ellipsis;
	white-space: nowrap;
}
//#endregion

//#region 味
.flavorName {
	margin-top: 4px;
	font-size: min(2.8em, 11cqw);
	font-weight: bold;
	line-height: 1.22;
}

.flavorChart {
	display: flex;
	align-items: flex-end;
	gap: 8px;
}

.glass {
	flex: 0 1 auto;
	min-width: 0;
	height: min(46cqh, 58cqw);
}

.recipe {
	flex: 1;
	min-width: 0;
	display: grid;
	gap: 8px;
	padding-bottom: 6px;
	font-size: 0.95em;
	line-height: 1.3;
}

.recipeItem {
	display: grid;
	grid-template-columns: 14px 1fr auto;
	gap: 8px;
	align-items: center;
}

.recipeDot {
	box-shadow: 0 0 0 2px var(--jw-ink);
}

.stampRow {
	display: flex;
	align-items: center;
	gap: 16px;
	margin-top: 12px;
	font-size: 0.9em;
	line-height: 1.4;
	white-space: pre-line;
}

.stamp {
	flex-shrink: 0;
	padding: 7px 11px;
	border: solid 3px var(--jw-ink);
	border-radius: 10px;
	font-size: 1.6em;
	line-height: 1;
	white-space: nowrap;
	transform: rotate(-4deg);
}
//#endregion

//#region まとめ
.picture {
	position: relative;
	flex: 1;
	min-height: 200px;
	display: grid;
	place-items: center;
}

.pictureImage {
	position: absolute;
	inset: 0;
	max-width: 100%;
	max-height: 100%;
	margin: auto;
	border-radius: 14px;
}

.actions {
	display: flex;
	flex-wrap: wrap;
	gap: 10px;

	> * {
		flex: 1 1 auto; // 文字が多いほうを広くする
	}
}

.wide {
	flex-basis: 100%;
}
//#endregion

// 背の低い画面でも、スクロールしないで全部見えるように詰める
@container (max-height: 620px) {
	.brand {
		padding-top: 6px;
	}

	.body {
		gap: 8px;
		padding: 8px 24px 16px;
	}

	.numberRow {
		--numberHeight: 15cqh;

		margin-top: 6px;
	}

	.coverSlice {
		top: 14cqh;
		width: min(60cqw, 40cqh);
	}

	.coverYear {
		--numberHeight: min(19cqh, 46cqw);
	}

	.coverFoot {
		gap: 10px;
	}

	.button {
		min-height: 40px;
		padding: 6px 14px;
	}

	.stack {
		margin-bottom: 8px;
	}

	.legendRow {
		padding: 1px 0;
	}

	.extra {
		padding: 6px 12px;
	}

	.facts {
		gap: 2px;
	}

	.bubble {
		--diameter: min(calc(var(--size) * 100cqw), calc(var(--size) * 52cqh));

		margin-bottom: 6px;
	}

	// 小さい丸では、数字が絵文字に重ならないように、下のふちにのせる
	.bubbleCount {
		right: 50%;
		bottom: -10px;
		padding: 1px 7px;
		transform: translateX(50%);
	}

	.calendar {
		max-height: 40cqh;
	}

	.people {
		margin-top: 4px;
	}

	.personAvatar {
		width: 44px;
		height: 44px;
		margin-bottom: 4px;
	}

	.bars {
		gap: 6px;
		font-size: 1em;
	}

	.barEmoji {
		height: 1.7em;
	}

	.bar {
		height: 24px;
	}

	.bestNote {
		margin-top: 8px;
		padding: 12px 16px;
	}

	.bestNoteText {
		-webkit-line-clamp: 3;
		line-clamp: 3;
	}

	.bestNoteImage {
		height: 18cqh;
	}

	.otherNotes {
		gap: 10px;
	}

	.otherNoteText {
		-webkit-line-clamp: 1;
		line-clamp: 1;
	}

	.bestFriendAvatar {
		width: 19cqh;
		height: 19cqh;
		margin-bottom: 10px;
	}

	.friends {
		gap: 6px;
	}

	.friendAvatar {
		width: 36px;
		height: 36px;
	}

	.hashtags {
		font-size: 0.85em;
	}

	.emojis {
		gap: 8px 14px;
		font-size: 2.2em;
	}

	.flavorName {
		font-size: min(2.3em, 10cqw);
	}

	.glass {
		height: min(36cqh, 58cqw);
	}

	.stampRow {
		margin-top: 8px;
	}

	.picture {
		min-height: 160px;
	}

	.actions {
		gap: 8px;
	}
}
</style>
