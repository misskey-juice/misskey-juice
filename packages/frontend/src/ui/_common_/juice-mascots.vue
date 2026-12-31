<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<!--
JUICE: 画面の上を動き回るマスコット(にゃんぷっぷー)。shimejiのように、落ちてきて投稿の上や画面の下に乗り、
ぴょこぴょこ歩く・座る・振り返る・画面の端を登る。つまんで投げられ、右クリック(長押し)でしまえる。
足場は data-juice-mascot-floor を付けた要素(投稿・デッキのカラム・ウインドウ)と ._panel の上の辺、それと画面の下。横の辺は壁として登れる。
画面の下の端にメニュー(data-juice-mascot-ground を付けた要素。スマホの下のメニューなど)があるときは、その上の辺を画面の下とみなす。
-->

<template>
<div v-if="!hidden" v-show="!covered" :class="[$style.root, { [$style.passThrough]: passThrough }]" data-juice-mascots aria-hidden="true">
	<img
		v-for="mascot in mascots"
		:key="mascot.id"
		:ref="el => setEl(mascot.id, el)"
		:class="$style.mascot"
		:style="{ width: `${size}px`, height: `${size}px` }"
		src="/client-assets/juice-mascot/normal/1.png"
		alt=""
		draggable="false"
		@pointerdown="onPointerDown(mascot, $event)"
		@contextmenu.prevent.stop="onContextMenu(mascot)"
		@wheel="onWheel"
	/>
	<div
		v-for="food in foods"
		:key="food.id"
		:ref="el => setFoodEl(food.id, el)"
		:class="$style.food"
		:style="{ width: `${food.size}px`, height: `${food.size}px`, fontSize: `${food.size * 0.8}px` }"
	>
		<MkEmoji :emoji="food.char" :class="$style.foodEmoji"/>
	</div>
</div>
</template>

<script lang="ts" setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { emojilist } from '@@/js/emojilist.js';
import * as os from '@/os.js';
import { i18n } from '@/i18n.js';
import { prefer } from '@/preferences.js';
import { mainRouter } from '@/router.js';

type Variant = 'normal' | 'black' | 'ghost';
type State = 'fall' | 'walk' | 'idle' | 'look' | 'climb' | 'mount' | 'drag' | 'seek' | 'eat' | 'crouch' | 'leap';
type Frame = '1' | '2' | '1-back' | '2-back';

// 足場の上に出てくる食べ物(Unicodeの食べ物の絵文字)
type Food = {
	id: number;
	char: string;
	x: number;
	y: number;
	size: number;
	// 乗っている足場。nullなら画面(ウインドウの中ならウインドウ)の下の端
	floor: Element | null;
	win: HTMLElement | null;
	bornAt: number;
	// どれだけ食べられたか(0〜1)
	eaten: number;
	// 食べ手がいなくなったあと、手の空いている子が食べに来てよくなる時刻(ms)
	freeAt: number;
	// 誰も食べに来なくて、しぼんで消え始めた時刻(ms)。消えていく途中でなければnull
	leaving: number | null;
};

type Mascot = {
	id: number;
	variant: Variant;
	x: number;
	y: number;
	vx: number;
	vy: number;
	dir: 1 | -1;
	state: State;
	// 今の状態を終える時刻(ms)
	until: number;
	// 乗っている足場。nullなら画面(ウインドウの中にいるときはウインドウ)の下の端
	floor: Element | null;
	// その場で跳ねた・つままれたときに、直前まで乗っていた足場。下りてきたら、ここへ戻る
	hopFloor: Element | null;
	// 登っている壁。nullなら画面(ウインドウの中にいるときはウインドウ)の端
	wall: Element | null;
	// 壁がある向き(1なら右、-1なら左)
	wallSide: 1 | -1;
	// 登っている壁の上の辺の高さ。スクロールなどで壁が動いたら、一緒に動くために覚えておく
	wallTop: number | null;
	// 壁から飛び降りたあと、すぐまた登らないようにする(ms)
	climbCooldownUntil: number;
	// 登りきった壁・ウインドウのふちの上へ跳び乗っている途中の、乗る先と跳び方。
	// 場所は乗る先から見たもの(fromX・toXは左の辺から、fromYは足が上の辺よりどれだけ下か)。乗る先がスクロールなどで動いても付いていく
	mount: { floor: Element; fromX: number; fromY: number; toX: number; duration: number } | null;
	// 離れた所の食べ物のそばへ跳んで行っている途中の、跳び方(sideは食べ物がある向き)。
	// 場所は着く所から見たもの(fromXは左右のずれ、fromYは足が着く所よりどれだけ下か。上なら負)。食べ物の足場がスクロールなどで動いても付いていく
	leap: { side: 1 | -1; fromX: number; fromY: number; lift: number; duration: number } | null;
	// 中にいるウインドウ。ウインドウのすぐ手前に出し、ウインドウの中だけを動く
	win: HTMLElement | null;
	// ウインドウの上の辺から中へ飛び込んでいる途中(ウインドウの上の端より上にいてもよい)
	entering: boolean;
	// 投げられて飛んでいる(飛び込んだ先がウインドウなら、中に入る)
	thrown: boolean;
	// 勢いよく落ちてきて、着地で跳ね返った回数
	bounces: number;
	// 食べに行っている・食べている食べ物(自分の近くに出てきたもの・食べ手がいなくなって残っていたもの)
	food: Food | null;
	// 残っている食べ物に気付けるようになる時刻(ms)。着地してすぐは、まだ気付かない
	noticeAt: number;
	// 次に食べ物が出てくる時刻(ms)
	snackAt: number;
	// 次にほかのマスコットへあいさつできる時刻(ms)
	greetAt: number;
	// 歩いているのに動けていないときに気付くため
	stuckCheckX: number;
	stuckCheckAt: number;
	// 動きの速さの、1匹ごとの違い(何匹もいるときに、動きがそろわないように)
	pace: number;
	// 歩く・登るときの、1歩の中での進み具合(0〜1)。前半は伸びて進み、後半は縮んで止まる
	gait: number;
	// 見た目だけの高さ(px)。歩くときの小さなジャンプと、おばけが浮いている分
	lift: number;
	hover: number;
	// 見た目だけの横のずれ(px)。壁の辺へ位置を合わせたときに、一度に飛ばず、すっと寄せるために使う
	slide: number;
	// つぶれ具合(正でつぶれる、負で伸びる)と、その変わる速さ。ばねで元に戻る
	squash: number;
	squashV: number;
	// 傾き(度)と、その変わる速さ。ばねで元に戻る
	tilt: number;
	tiltV: number;
	// 傾きの中心(体の下の真ん中から見た位置)。つままれている間は、つまんだ所
	pivotX: number;
	pivotY: number;
	shownSrc: string;
	shownTransform: string;
};

// つまんでいる手(マウス・指)の通った所。tは知らせが届いた時刻、atは手が動いた時刻(イベントの時刻)
type DragSample = { t: number; at: number; x: number; y: number };

// つまんでいる手(マウス・指)1つ分
type Drag = {
	m: Mascot;
	pointerId: number;
	// つまんだ所(体の左上から見た位置)と、つまみ始めた場所
	dx: number;
	dy: number;
	startX: number;
	startY: number;
	// つまんでから動かしたか(動かさずに離したら、つついたことになる)
	moved: boolean;
	samples: DragSample[];
	// マウスか(指・ペンは、押さえたままでいるとメニューが出る)
	mouse: boolean;
	// 指で押さえたまま動かさずにいたときに、メニューを出すタイマー
	longPressTimer: number | null;
};

const VARIANTS: Variant[] = ['normal', 'black', 'ghost'];
const FLOOR_SELECTOR = '[data-juice-mascot-floor], ._panel';
const WINDOW_SELECTOR = '[data-juice-mascot-window]';
const GROUND_SELECTOR = '[data-juice-mascot-ground]';
// 画面の下の端にあるメニューを探し直す間隔(ms)
const GROUND_RECHECK = 500;
const GRAVITY = 1800;
const MAX_FALL_SPEED = 1400;
// おばけは、ふわっと落ちる・跳ぶ(重さの割合)
const GHOST_FLOAT = 0.55;
// つまんだまま動かさずに離したら、つついたとみなす距離(px)。指・ペンは、押さえているだけでも少しずれるので、広めに見る
const POKE_DISTANCE = 4;
const TOUCH_POKE_DISTANCE = 10;
// 指・ペンで押さえたまま、動かさずにこれだけ経ったら、メニューを出す(ms)
const LONG_PRESS = 500;
// 長押しでメニューを出した指が離れてから、これだけの間は、その指のタップで出る知らせを捨てる(ms)
const TAP_GUARD = 700;
// これより長く止まっていた(タブを隠していた・ドロワーの下になっていた)あとは、食べ物の出る時刻をずらし直す(ms)
const LONG_PAUSE = 5000;
// 動きの計算で思わぬエラーが、この時間(ms)より短い間をおいて、この回数続いたら、しまう
const FAILURE_WINDOW = 60_000;
const MAX_FAILURES = 3;
// 飛んでいるとき、壁にしがみつく横向きの速さ(px/s)
const GRAB_SPEED = 150;
// 歩くときの1歩(伸びて前へ跳ねる→縮んで止まる)にかかる時間(秒)、そのうち跳ねている割合、跳ねる高さ(大きさに対する割合)
const STEP_DURATION = 0.52;
const STEP_AIR = 0.56;
const STEP_LIFT = 0.11;
// 登るときの1かき(伸びて上へ進む→縮んで止まる)にかかる時間(秒)と、そのうち進んでいる割合
const CLIMB_STEP_DURATION = 0.62;
const CLIMB_STEP_REACH = 0.5;
// 登りきった壁の上へ跳び乗るとき: 体がどれだけ上の辺から出たら跳ぶか・乗る先よりどれだけ高く跳び上がるか(どちらも大きさに対する割合)
const MOUNT_PEEK = 0.5;
const MOUNT_LIFT = 0.3;
// つぶれ具合のばね(着地したとき・向きを変えたときなどに、ぷるんと揺れて戻る)
const SQUASH_STIFFNESS = 320;
const SQUASH_DAMPING = 13;
// 傾きのばね(つままれて揺れる・飛んでいるときに傾く)
const TILT_STIFFNESS = 130;
const TILT_DAMPING = 9;
// これより速く落ちてきたら、着地で跳ね返る(px/s)。跳ね返る速さの割合と、続けて跳ね返る回数
const BOUNCE_SPEED = 650;
const BOUNCE_RATE = 0.32;
const BOUNCE_MAX = 2;
// 投げる速さは、離す直前のこの時間(ms)の動きで決める。これより長く止めてから離したら、投げずにその場で落とす
const THROW_WINDOW = 100;
const THROW_STILL = 70;
// 食べ物が出てくる間隔(ms)。最初は少し早め
const SNACK_FIRST_MIN = 10_000;
const SNACK_FIRST_MAX = 40_000;
const SNACK_MIN = 30_000;
const SNACK_MAX = 90_000;
// 食べる時間(ms)、食べ手がいない食べ物が残っていられる時間(出てきてから、ms)、それを過ぎてしぼんで消えるのにかかる時間(ms)
const EAT_DURATION = 2400;
const FOOD_LIFETIME = 30_000;
const FOOD_FADE = 250;
// 食べ物に口が届く距離(体の真ん中から食べ物の真ん中まで。大きさに対する割合)
const EAT_REACH = 0.35;
// 食べ手がつままれたり落ちたりして残った食べ物に、手の空いている子が気付くまでの時間(ms)。食べに行くのは、そのとき、いちばん近くにいる子(すぐ離されて近くにいれば、元の子)
const FOOD_NOTICE_MIN = 1200;
const FOOD_NOTICE_MAX = 1600;
// 着地してから、残っている食べ物に気付くまでの時間(ms)
const LAND_NOTICE_MIN = 300;
const LAND_NOTICE_MAX = 600;
// 残った食べ物が同じ足場の上のこれより近く(大きさに対する割合)にあれば、走って行く。もっと遠い・ほかの足場にあるときは、跳んで行く
const SEEK_RANGE = 4;
// 跳んで行く前に縮んでためる時間(ms)と、跳んでいるときの横向きの速さの上限(px/s)
const LEAP_CROUCH = 180;
const LEAP_MAX_SPEED = 1500;
// 食べ物にしない絵文字(食器・調味料・お酒など)
const NOT_FOOD = new Set(['bone', 'ice_cube', 'salt', 'spoon', 'fork_and_knife', 'plate_with_cutlery', 'chopsticks', 'pouring_liquid', 'jar', 'beer', 'beers', 'clinking_glasses', 'wine_glass', 'tumbler_glass', 'cocktail', 'tropical_drink', 'champagne', 'sake']);
const FOOD_EMOJIS = emojilist.filter(emoji => emoji.category === 'food_and_drink' && !NOT_FOOD.has(emoji.name)).map(emoji => emoji.char);

// 画像(128px四方、左向き)の中で、体が描かれている位置のずれ(大きさに対する割合)。体の下の真ん中を足場の上に合わせるために、画像をこれだけ動かして出す。
// 伸びた姿(1)は縮んだ姿(2)より上・前に描かれているので、そろえないと、画像が切り替わるたびに体がずれ、縮んだ姿は足場から浮いて見える
const SPRITE_SHIFT: Record<Variant, Record<'tall' | 'flat', { x: number; y: number }>> = {
	normal: { tall: { x: 4.5 / 128, y: 12 / 128 }, flat: { x: -1 / 128, y: 5 / 128 } },
	black: { tall: { x: 4.5 / 128, y: 12 / 128 }, flat: { x: -1 / 128, y: 5 / 128 } },
	ghost: { tall: { x: 2.5 / 128, y: 6 / 128 }, flat: { x: -1.5 / 128, y: 3 / 128 } },
};

// スクロールバーを除いた、見えている広さ(window.innerWidthはスクロールバーの幅も含むため、端でスクロールバーの下にもぐってしまう)
function viewW() {
	return window.document.documentElement.clientWidth;
}

function viewH() {
	return window.document.documentElement.clientHeight;
}

const props = defineProps<{
	// 手前にドロワー(スマホのメニュー・ウィジェット)が出ている。その間は、隠して止めておく(ドロワーより手前に出て、ドロワーの中を押せなくしてしまうため)
	covered?: boolean;
}>();

// 「しまう」を選んだら、読み込み直すまで出さない(全部のマスコットで共通)
const hidden = ref(false);
const paused = computed(() => hidden.value || props.covered === true);

// 大きさと数。数として読めない値(同期・バックアップで、ほかのバージョンの値が入ってきたときなど)は、初めの値にする
const size = computed(() => {
	const value = Number(prefer.r.juiceMascotSize.value);
	return Number.isFinite(value) ? clamp(value, 32, 128) : 64;
});
const count = computed(() => {
	const value = Math.round(Number(prefer.r.juiceMascotCount.value));
	return Number.isFinite(value) ? clamp(value, 1, 5) : 1;
});

const mascots = shallowRef<Mascot[]>([]);
const els = new Map<number, HTMLImageElement>();
const foods = shallowRef<Food[]>([]);
const foodEls = new Map<number, HTMLElement>();
let nextId = 0;

// マウスが最後にあった場所。止まっているマスコットが、近くのマウスのほうを向くために覚えておく
const pointer = { x: 0, y: 0, movedAt: -Infinity };

// つまんでいる手(マウス・指)ごとの、つまんでいるマスコット。指が何本あっても、1本につき1匹ずつ、別々につまめる
const drags = new Map<number, Drag>();

// ファイルなどをドラッグしている間は、マスコットを素通しにする(マスコットの上で離しても、下にある投稿フォームなどへ届くように)
const passThrough = ref(false);

// 画面の下(地面)の高さ。1フレームに1回、調べ直す
let ground = 0;
let groundEls: Element[] = [];
let groundCheckedAt = -Infinity;

// マスコットのメニューを出している間は、重ねて出さない
let menuShowing = false;

// 長押しでメニューを出した指(離したときのタップを捨てるために覚えておく)
let guarded: { pointerId: number; timer: number | null } | null = null;

// 動きの計算で思わぬエラーが続けて出た回数と、最後に出た時刻
let failures = 0;
let lastFailureAt = -Infinity;

function setEl(id: number, el: unknown) {
	if (el instanceof HTMLImageElement) els.set(id, el);
	else els.delete(id);
}

function setFoodEl(id: number, el: unknown) {
	if (el instanceof HTMLElement) foodEls.set(id, el);
	else foodEls.delete(id);
}

function random(min: number, max: number) {
	return min + Math.random() * (max - min);
}

function clamp(value: number, min: number, max: number) {
	return Math.min(max, Math.max(min, value));
}

/** ばねで目標へ近づける(行きすぎて、揺れながら落ち着く)。新しい値と速さを返す */
function spring(value: number, velocity: number, target: number, stiffness: number, damping: number, dt: number): [number, number] {
	const v = velocity + (-stiffness * (value - target) - damping * velocity) * dt;
	return [value + v * dt, v];
}

/**
 * 跳ぶときの曲線(投げ上げたときと同じ放物線)での、着く所から見た足の高さ(下が正)。
 * fromYは跳び始めの足が着く所よりどれだけ下か(上なら負)、liftは着く所よりどれだけ高く上がるか、pは進み具合(0〜1)。
 * いちばん高い所は、着く所よりも跳び始めよりも上にすること(lift > 0 で、fromY + lift > 0。そうでないと計算できない)
 */
function arcY(fromY: number, lift: number, p: number): number {
	const rise = fromY + lift;
	// いちばん高い所に着く時点。上がる高さのほうが大きければ、真ん中より後ろになる
	const peak = Math.sqrt(rise) / (Math.sqrt(rise) + Math.sqrt(lift));
	const q = (p - peak) / peak;
	return rise * q * q - lift;
}

/** ↑の曲線を、本当に跳んだときと同じ時間で進むための、かかる時間(ms)。いちばん高い所まで上がる時間 + そこから着く所へ下りる時間 */
function arcDuration(fromY: number, lift: number, gravity: number): number {
	return (Math.sqrt(2 * (fromY + lift) / gravity) + Math.sqrt(2 * lift / gravity)) * 1000;
}

/** 落ちる・跳ぶときの重さ。おばけは、ふわっと落ちる・跳ぶ */
function gravityOf(m: Mascot): number {
	return GRAVITY * (m.variant === 'ghost' ? GHOST_FLOAT : 1);
}

/** ぷるんとさせる(正でつぶれる、負で伸びる) */
function kick(m: Mascot, power: number) {
	m.squashV += power;
}

/** 向きを変える。変えたら、少しつぶれる */
function face(m: Mascot, dir: 1 | -1) {
	if (m.dir === dir) return;
	m.dir = dir;
	kick(m, 1.6);
}

function turnAround(m: Mascot) {
	face(m, m.dir === 1 ? -1 : 1);
}

/** 壁の辺に横の位置を合わせる。壁に重なっていて離れているときも、見た目は一度に飛ばさず、すっと寄せる */
function alignX(m: Mascot, x: number) {
	m.slide += m.x - x;
	m.x = x;
}

function pickVariant(): Variant {
	// おまかせ(random)と、知らない値(同期・バックアップで、ほかのバージョンの値が入ってきたときなど)は、1匹ずつ選ぶ
	const chosen = prefer.s.juiceMascotVariant;
	return VARIANTS.find(variant => variant === chosen) ?? VARIANTS[Math.floor(Math.random() * VARIANTS.length)];
}

function spawn(index: number): Mascot {
	const now = performance.now();
	return {
		id: nextId++,
		variant: pickVariant(),
		x: random(0, Math.max(0, viewW() - size.value)),
		// 何匹もいるときは、少しずつずらして上から落とす
		y: -size.value - index * size.value * 1.5,
		vx: 0,
		vy: 0,
		dir: Math.random() < 0.5 ? 1 : -1,
		state: 'fall',
		until: now,
		floor: null,
		hopFloor: null,
		wall: null,
		wallSide: 1,
		wallTop: null,
		climbCooldownUntil: 0,
		mount: null,
		leap: null,
		win: null,
		entering: false,
		thrown: false,
		bounces: 0,
		food: null,
		noticeAt: now,
		snackAt: now + random(SNACK_FIRST_MIN, SNACK_FIRST_MAX),
		greetAt: now + random(3000, 8000),
		stuckCheckX: 0,
		stuckCheckAt: now,
		pace: random(0.88, 1.14),
		gait: 0,
		lift: 0,
		hover: 0,
		slide: 0,
		squash: 0,
		squashV: 0,
		tilt: 0,
		tiltV: 0,
		pivotX: 0,
		pivotY: 0,
		shownSrc: '',
		shownTransform: '',
	};
}

function rebuild() {
	// つまんでいる最中の子も作り直すので、つまんでいた手は忘れる
	forgetDrags();
	mascots.value = Array.from({ length: count.value }, (_, i) => spawn(i));
	foods.value = [];
}

function setState(m: Mascot, state: State, now: number, duration = 0) {
	// 食べに行く途中・食べている途中で落ちたり、つままれたりしたら、手を離す。
	// 食べ物は残って、少ししたら、手の空いている近くの子(すぐ離されて近くにいれば、元の子)が食べに来る
	if (m.food != null && state !== 'seek' && state !== 'eat' && state !== 'crouch' && state !== 'leap') {
		m.food.freeAt = now + random(FOOD_NOTICE_MIN, FOOD_NOTICE_MAX);
		m.food = null;
	}
	// 跳ねる前の足場を覚えておくのは、下りてくるまで(空中にいる・つままれている間)
	if (state !== 'fall' && state !== 'drag') m.hopFloor = null;
	// 歩くときの小さなジャンプは見た目だけなので、空中へ出るときに、本当の高さへ移す(位置が飛ばないように)
	if (state === 'fall' || state === 'drag' || state === 'leap') {
		m.y -= m.lift;
		m.lift = 0;
	}
	if (state !== 'fall') m.bounces = 0;
	if (state !== 'mount') m.mount = null;
	if (state !== 'leap') m.leap = null;
	// 動き出すときは、少し縮んでから(ためてから)1歩目を出す
	const wasStepping = m.state === 'walk' || m.state === 'seek';
	if (state === 'climb' || ((state === 'walk' || state === 'seek') && !wasStepping)) m.gait = 0.8;
	m.state = state;
	m.until = now + duration;
	if (state === 'walk') {
		m.stuckCheckX = m.x;
		m.stuckCheckAt = now;
	}
}

/** 着地したあと、次に何をするか決める */
function chooseNext(m: Mascot, now: number) {
	// ウインドウの上の辺に乗っていたら、ときどき中へ飛び込む
	const winBelow = m.floor != null ? windowOfBody(m.floor) : null;
	if (winBelow != null && Math.random() < 0.3) {
		hopInto(m, winBelow, now);
		return;
	}
	const r = Math.random();
	if (r < 0.5) {
		if (Math.random() < 0.4) turnAround(m);
		setState(m, 'walk', now, random(2000, 6000));
	} else if (r < 0.75) {
		// ときどき、ぷるんと体を揺らす
		if (Math.random() < 0.35) kick(m, random(2, 3));
		setState(m, 'idle', now, random(1500, 4000));
	} else if (r < 0.9) {
		setState(m, 'look', now, random(800, 1800));
	} else {
		// 小さく跳ねる
		m.vx = m.dir * random(60, 160);
		m.vy = -random(300, 500);
		leaveFloor(m);
		kick(m, -2);
		setState(m, 'fall', now);
	}
}

/**
 * 足場からその場で跳ねる・つままれるときに、足場を離れる。離れる前の足場は覚えておいて、下りてきたら、そこへ戻る(findLanding)。
 * メニューやダイアログが開いている間は、その下の画面のものがelementsFromPointに出てこない(フォーカスを閉じ込めるためにinertになる)ので、
 * 画面を調べるだけだと、跳ねるたびに足場をすり抜けて、いちばん下まで落ちてしまう
 */
function leaveFloor(m: Mascot) {
	m.hopFloor = m.floor ?? m.hopFloor;
	m.floor = null;
}

function isMascotEl(el: Element) {
	return el instanceof HTMLImageElement && [...els.values()].includes(el);
}

type Bounds = { left: number; top: number; right: number; bottom: number };

function windowOf(el: Element | null): HTMLElement | null {
	return el?.closest<HTMLElement>(WINDOW_SELECTOR) ?? null;
}

/** ウインドウの本体(ウインドウの直下の子)。外から見たウインドウの辺は、これの辺 */
function windowBodyOf(win: HTMLElement): Element {
	return win.querySelector(`:scope > :is(${FLOOR_SELECTOR})`) ?? win;
}

/** 要素がウインドウの本体(外から見たウインドウ)なら、そのウインドウ */
function windowOfBody(el: Element): HTMLElement | null {
	const win = windowOf(el);
	return win != null && el === windowBodyOf(win) ? win : null;
}

/** ウインドウの上の辺から、ぴょんと中へ飛び込む */
function hopInto(m: Mascot, win: HTMLElement, now: number) {
	m.win = win;
	m.entering = true;
	m.floor = null;
	m.wall = null;
	m.vx = m.dir * random(30, 90);
	m.vy = -random(250, 380);
	kick(m, -2);
	setState(m, 'fall', now);
	// 乗っていたウインドウの上の辺へは戻らない(中へ落ちる)
	m.hopFloor = null;
}

/**
 * 登ってきた壁・ウインドウのふちの上へ、ぴょんと跳び乗る。
 * toXは乗る場所(乗る先の左の辺から見た位置)、dirは乗ったあとに歩き出す向き
 */
function mountOnto(m: Mascot, floor: Element, toX: number, dir: 1 | -1, now: number) {
	const s = size.value;
	const rect = floor.getBoundingClientRect();
	const fromY = Math.max(0, m.y + s - rect.top);
	// 本当に跳んだときと同じ時間をかける
	const duration = arcDuration(fromY, s * MOUNT_LIFT, gravityOf(m));
	m.mount = { floor, fromX: m.x - rect.left, fromY, toX, duration };
	m.dir = dir;
	m.wall = null;
	m.floor = null;
	// 伸び上がる
	kick(m, -2);
	setState(m, 'mount', now, duration);
}

/** ウインドウの中で上の端まで登ったら、ふちの上へ跳び乗って外へ出る(乗ったあとは、ウインドウの上の辺を歩く) */
function climbOut(m: Mascot, now: number) {
	if (m.win == null) return;
	const s = size.value;
	const body = windowBodyOf(m.win);
	const rect = body.getBoundingClientRect();
	// 登っていた壁と反対(ウインドウの内側)へ、少し寄った所に乗る
	const inward = m.wallSide === 1 ? -1 : 1;
	const toX = clamp(m.x + inward * s * 0.4, rect.left, Math.max(rect.left, rect.right - s)) - rect.left;
	mountOnto(m, body, toX, inward, now);
}

/** 足場・壁の要素が、ウインドウの中のもの(本体そのものは除く)なら、そのウインドウ */
function innerWindowOf(el: Element): HTMLElement | null {
	const win = windowOf(el);
	return win != null && el !== windowBodyOf(win) ? win : null;
}

/** 体の真ん中のいちばん手前にあるものがウインドウの中なら、そのウインドウ */
function windowAtCenter(m: Mascot): HTMLElement | null {
	const s = size.value;
	const top = window.document.elementsFromPoint(m.x + s / 2, m.y + s / 2).find(el => !isMascotEl(el));
	return top != null ? windowOf(top) : null;
}

/** いる場所の広さ。ウインドウの中にいるときはウインドウの中、それ以外は画面 */
function boundsOf(m: Mascot): Bounds {
	return boundsOfWin(m.win);
}

/**
 * 足場・壁として使える要素か。ウインドウの中にいるときはそのウインドウの中のものだけ。
 * 外にいるときに、ウインドウの中のものに当たったら、ウインドウの本体(外から見たウインドウ)に置き換える
 */
function usable(m: Mascot, el: Element): Element | null {
	if (m.win != null) return m.win.contains(el) && el !== windowBodyOf(m.win) ? el : null;
	const win = innerWindowOf(el);
	return win != null ? windowBodyOf(win) : el;
}

/** 落ちている間に、足が通った場所に足場の上の辺があれば、そこに乗る */
function findLanding(m: Mascot, b: Bounds, prevBottom: number, nextBottom: number): { top: number; floor: Element | null } | null {
	if (nextBottom >= b.bottom) return { top: b.bottom, floor: null };
	if (nextBottom <= b.top) return null;
	const cx = m.x + size.value / 2;
	// その場で跳ねた・つつかれただけなら、跳ねる前の足場へ戻る。これは、足場の場所だけを見て決める(leaveFloor)。
	// つつかれている間に、いるウインドウが変わっていたら(updateWindow)、戻らない(ウインドウの中にいるのに、外の足場に乗ってしまう)
	if (m.hopFloor != null && usable(m, m.hopFloor) === m.hopFloor) {
		const top = topOf(m.hopFloor, cx, b);
		if (top != null && top >= prevBottom - 1 && top <= nextBottom) return { top, floor: m.hopFloor };
	}
	for (const el of window.document.elementsFromPoint(cx, nextBottom)) {
		if (isMascotEl(el)) continue;
		const found = el.closest(FLOOR_SELECTOR);
		const floor = found != null ? usable(m, found) : null;
		if (floor == null) continue;
		// 乗れるかどうかは、乗ったあとに「まだ足の下にあるか」を見るのと同じ決まり(topOf)で決める。
		// elementsFromPointは場所を1px単位に丸めるので、足場の左の辺のすぐ外(0.5px以内)でも当たる。
		// それを足場とみなすと、乗る→足の下に無いので落ちる→また乗る、を毎フレームくり返して、その場で固まってしまう
		const top = topOf(floor, cx, b);
		if (top != null && top >= prevBottom - 1 && top <= nextBottom) return { top, floor };
	}
	return null;
}

/** 歩いている先に、足場(投稿・パネル)の横の辺があれば、それを壁として返す */
function findWall(m: Mascot, b: Bounds, frontNew: number): { el: Element; edge: number } | null {
	const s = size.value;
	const cx = m.x + s / 2;
	const midY = m.y + s / 2;
	for (const el of window.document.elementsFromPoint(frontNew + m.dir, midY)) {
		if (isMascotEl(el)) continue;
		const found = el.closest(FLOOR_SELECTOR);
		const wall = found != null ? usable(m, found) : null;
		if (wall == null || wall === m.floor) continue;
		const rect = wall.getBoundingClientRect();
		const edge = m.dir === 1 ? rect.left : rect.right;
		// 体の真ん中が外にあって、進む先が辺に届いたら壁。投稿から落ちて半分重なったまま着地していても、外側から近づけば登る。
		// 真ん中が中にある(投稿の中から出ていく)ときは、壁にしない
		const hit = m.dir === 1 ? cx < edge && frontNew >= edge : cx > edge && frontNew <= edge;
		// 端と辺のすき間に体が収まらないときは、壁にしない(端で向きを変えるたびに壁にぶつかって、動けなくなるため)
		const fits = m.dir === 1 ? edge - s >= b.left : edge + s <= b.right;
		if (hit && fits && rect.top < midY && rect.bottom >= midY) return { el: wall, edge };
	}
	return null;
}

/** 登っている壁のすぐ上に、同じ辺に並んでいる足場(積み重なった投稿など)があれば返す */
function findWallAbove(m: Mascot, b: Bounds, rect: DOMRect): Element | null {
	if (m.wall == null || rect.top <= b.top + 2) return null;
	const edge = m.wallSide === 1 ? rect.left : rect.right;
	const probeX = m.wallSide === 1 ? edge + 2 : edge - 2;
	for (const el of window.document.elementsFromPoint(probeX, rect.top - 2)) {
		if (isMascotEl(el)) continue;
		const found = el.closest(FLOOR_SELECTOR);
		const above = found != null ? usable(m, found) : null;
		if (above == null || above === m.wall) continue;
		const r = above.getBoundingClientRect();
		const aboveEdge = m.wallSide === 1 ? r.left : r.right;
		if (Math.abs(aboveEdge - edge) <= 4 && r.bottom >= rect.top - 4 && r.top < rect.top) return above;
	}
	return null;
}

function startClimb(m: Mascot, wall: Element | null, side: 1 | -1, now: number) {
	m.thrown = false;
	m.floor = null;
	m.wall = wall;
	m.wallSide = side;
	m.wallTop = wall != null ? wall.getBoundingClientRect().top : null;
	// ぺたっと張り付く
	kick(m, 1.5);
	// 投稿などの壁は上まで登りきって乗れるよう、端より長く登る。ウインドウの中では、上まで登って外へ出られるよう長めに
	setState(m, 'climb', now, wall != null || m.win != null ? random(4000, 10000) : random(1500, 5000));
}

/** 壁から離れて飛び降りる */
function jumpOff(m: Mascot, b: Bounds, now: number) {
	m.dir = m.wallSide === 1 ? -1 : 1;
	m.vx = m.dir * random(80, 180);
	m.vy = -random(0, 200);
	m.y = Math.max(b.top, m.y);
	m.wall = null;
	m.floor = null;
	m.climbCooldownUntil = now + 3000;
	kick(m, -2);
	setState(m, 'fall', now);
}

/** 足場の端から、ぴょんと飛び降りる */
function hopOff(m: Mascot, speed: number, now: number) {
	m.vx = m.dir * speed * random(1.4, 2.2);
	m.vy = -random(180, 300);
	m.floor = null;
	kick(m, -2);
	setState(m, 'fall', now);
}

/** 乗っている足場が、まだ足の下にあるか(無ければ落ちる) */
function floorTop(m: Mascot, b: Bounds): number | null {
	return topOf(m.floor, m.x + size.value / 2, b);
}

/** 足場の上の辺の高さ。足場が消えたり、真ん中(cx)が足場から外れたりしたらnull */
function topOf(floor: Element | null, cx: number, b: Bounds): number | null {
	if (floor == null) return b.bottom;
	if (!floor.isConnected) return null;
	const rect = floor.getBoundingClientRect();
	// 体がおさまらないほど上の端に近い足場には乗らない(デッキのカラムの上の辺など。乗ると、体が画面・ウインドウの上へはみ出して、ほとんど見えなくなる)。
	// スクロールして上へ出ていく足場に乗っているときは、頭が上の端に付いたところで下りる。ウインドウの中の足場も、同じ
	if (rect.width === 0 || rect.top < b.top + size.value || rect.top > b.bottom || cx < rect.left || cx > rect.right) return null;
	return rect.top;
}

/**
 * 画面の下(地面)の高さを調べ直す。
 * 画面の下の端にメニュー(スマホの下のメニュー、デッキの下のメニュー・ナビゲーションバー)があるときは、その上の辺を地面にする。
 * 画面の下の端まで下りると、メニューのボタンの上に立ってしまい、ボタンを押そうとしてもマスコットに当たる
 */
function updateGround(now: number) {
	if (now - groundCheckedAt >= GROUND_RECHECK || groundEls.some(el => !el.isConnected)) {
		groundEls = [...window.document.querySelectorAll(GROUND_SELECTOR)];
		groundCheckedAt = now;
	}
	const width = viewW();
	let y = viewH();
	// 下から順に見て、地面の上にすき間なく重なっているものだけを足していく(画面の幅の半分に満たないものは、地面にしない)
	const rects = groundEls.map(el => el.getBoundingClientRect()).filter(rect => rect.height > 0 && rect.width >= width / 2);
	rects.sort((a, b) => b.bottom - a.bottom);
	for (const rect of rects) {
		if (rect.bottom >= y - 1 && rect.top < y) y = rect.top;
	}
	ground = y;
}

/** ウインドウの中の広さ。ウインドウが無い・閉じて消えたときは、画面の広さ(消えたウインドウの広さは0なので、それに合わせると画面の左上へ飛んでしまう) */
function boundsOfWin(win: HTMLElement | null): Bounds {
	if (win != null && win.isConnected) {
		const r = win.getBoundingClientRect();
		return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
	}
	return { left: 0, top: 0, right: viewW(), bottom: ground };
}

//#region 歩き方
/**
 * 1歩を進める。前半(reachまで)は伸びて進み、後半は縮んで止まる。
 * この呼び出しで進んだ分を、1歩の長さに対する割合で返す
 */
function advance(m: Mascot, dt: number, duration: number, reach: number): number {
	const step = dt / duration;
	if (m.variant === 'ghost') {
		// おばけは跳ねずに、すーっと進む
		m.gait = (m.gait + step) % 1;
		return step;
	}
	const progress = (gait: number) => Math.min(1, gait / reach);
	const prev = m.gait;
	let next = prev + step;
	let moved: number;
	if (next >= 1) {
		// 次の1歩へ。伸び上がる
		next -= 1;
		moved = (1 - progress(prev)) + progress(next);
		kick(m, -1.2);
	} else {
		moved = progress(next) - progress(prev);
		// 進み終わって、縮む
		if (prev < reach && next >= reach) kick(m, 1.2);
	}
	m.gait = next;
	return moved;
}

/** 歩くときの小さなジャンプの高さ(px)。1歩の前半で弧を描いて、後半は足場の上 */
function hopLift(m: Mascot): number {
	if (m.variant === 'ghost' || m.gait >= STEP_AIR) return 0;
	const u = m.gait / STEP_AIR;
	return 4 * u * (1 - u) * STEP_LIFT * size.value;
}

/** ほかのマスコットと、あいさつできる状態か */
function canGreet(m: Mascot, now: number): boolean {
	return now >= m.greetAt && (m.state === 'walk' || m.state === 'idle' || m.state === 'look');
}

/** 歩いている先に、同じ足場にいて、あいさつできるほかのマスコットがいれば返す */
function findFriend(m: Mascot, now: number): Mascot | null {
	const s = size.value;
	for (const o of mascots.value) {
		if (o === m || o.win !== m.win || o.floor !== m.floor || !canGreet(o, now)) continue;
		const gap = (o.x - m.x) * m.dir;
		if (gap > 0 && gap < s * 0.9 && Math.abs(o.y - m.y) < s * 0.5) return o;
	}
	return null;
}

/** 鉢合わせした2匹が、向き合って、ぴょんと跳ねる */
function greet(one: Mascot, another: Mascot, now: number) {
	for (const [m, other] of [[one, another], [another, one]] as const) {
		face(m, other.x >= m.x ? 1 : -1);
		m.greetAt = now + random(15_000, 30_000);
		m.vx = 0;
		m.vy = -random(230, 330);
		leaveFloor(m);
		kick(m, -2);
		setState(m, 'fall', now);
	}
}
//#endregion

//#region 食べ物
/** 乗っている足場の上、少し先に食べ物を出して、食べに行く */
function spawnFood(m: Mascot, b: Bounds, now: number) {
	const s = size.value;
	const fs = Math.round(s * 0.45);
	const range = m.floor != null ? m.floor.getBoundingClientRect() : b;
	const left = Math.max(range.left, b.left);
	const right = Math.min(range.right, b.right) - fs;
	if (right <= left || FOOD_EMOJIS.length === 0) return;
	const muted = prefer.s.mutingEmojis;
	const candidates = FOOD_EMOJIS.filter(c => !muted.includes(c));
	if (candidates.length === 0) return;
	const side = Math.random() < 0.7 ? m.dir : -m.dir;
	const x = Math.min(Math.max(left, m.x + s / 2 + side * random(1.2, 3) * s - fs / 2), right);
	const food: Food = {
		id: nextId++,
		char: candidates[Math.floor(Math.random() * candidates.length)],
		x,
		y: (m.floor != null ? range.top : b.bottom) - fs,
		size: fs,
		floor: m.floor,
		win: m.win,
		bornAt: now,
		eaten: 0,
		freeAt: now,
		leaving: null,
	};
	foods.value = [...foods.value, food];
	m.food = food;
	setState(m, 'seek', now, 15_000);
}

function removeFood(food: Food) {
	foods.value = foods.value.filter(f => f !== food);
	for (const m of mascots.value) {
		if (m.food === food) {
			m.food = null;
			// 跳んでいる途中(leap)なら、そのまま落ちる(updateで見る)
			if (m.state === 'seek' || m.state === 'eat' || m.state === 'crouch') setState(m, 'idle', performance.now(), random(800, 1500));
		}
	}
}

/** 食べ手がいなくなって残った食べ物を食べに行ける子(同じ場所にいて、手が空いていて、着地したばかりでない子)のうち、いちばん近い子 */
function findTaker(f: Food, now: number): Mascot | null {
	const s = size.value;
	let taker: Mascot | null = null;
	let nearest = Infinity;
	for (const m of mascots.value) {
		if (m.win !== f.win || now < m.noticeAt || (m.state !== 'idle' && m.state !== 'walk' && m.state !== 'look')) continue;
		const distance = Math.hypot(f.x + f.size / 2 - (m.x + s / 2), f.y + f.size - (m.y + s));
		if (distance < nearest) {
			taker = m;
			nearest = distance;
		}
	}
	return taker;
}

/** 残っている食べ物を食べに行かせる。同じ足場の近くにあれば走って行き、離れていれば、ためてから跳んで行く */
function goEat(m: Mascot, f: Food, now: number) {
	const s = size.value;
	const dx = f.x + f.size / 2 - (m.x + s / 2);
	m.food = f;
	face(m, dx >= 0 ? 1 : -1);
	if (m.floor === f.floor && Math.abs(dx) <= s * SEEK_RANGE) {
		setState(m, 'seek', now, 15_000);
		return;
	}
	// 縮んで、ためる
	kick(m, 2);
	setState(m, 'crouch', now, LEAP_CROUCH);
}

/**
 * 食べ物のそばの、食べるときに立つ場所(体の左の端)。sideは、そこから見て食べ物がある向き。足場・画面(ウインドウ)からはみ出さない。
 * 食べ物が出たあとで画面(ウインドウ)が狭くなった・足場やウインドウが横へ動いたなどで、口が届く所に立てなくなっていたらnull
 * (出たばかりの食べ物には、必ず立てる所がある。sideがどちらでも、nullになるかどうかは同じ)
 */
function eatSpot(f: Food, side: 1 | -1, b: Bounds): number | null {
	const s = size.value;
	const range = f.floor != null ? f.floor.getBoundingClientRect() : b;
	const fcx = f.x + f.size / 2;
	// 体の真ん中を置ける範囲(足場の上で、画面・ウインドウからはみ出さない所)
	const min = Math.max(range.left, b.left + s / 2);
	const max = Math.min(range.right, Math.max(b.left, b.right - s) + s / 2);
	if (min > max) return null;
	// 足場の端ぎりぎりには立たない(1px内側。そこまでの幅が無ければ真ん中)
	const margin = Math.min(1, (max - min) / 2);
	const cx = clamp(fcx - side * s * 0.3, min + margin, max - margin);
	return Math.abs(fcx - cx) <= s * EAT_REACH ? cx - s / 2 : null;
}

/** 離れた所にある食べ物のそばへ、ぴょーんと跳んで行く */
function leapTo(m: Mascot, f: Food, b: Bounds, now: number) {
	const s = size.value;
	const fcx = f.x + f.size / 2;
	const side = fcx >= m.x + s / 2 ? 1 : -1;
	const top = topOf(f.floor, fcx, b);
	const spot = eatSpot(f, side, b);
	// ためている間に、食べ物の足場が消えた・食べ物のそばに立てなくなった。あきらめる(食べ物も、すぐ消える)
	if (top == null || spot == null) {
		setState(m, 'idle', now, random(800, 1500));
		return;
	}
	const g = gravityOf(m);
	const fromX = m.x - spot;
	const fromY = m.y - m.lift + s - top;
	// 跳び始めと着く所の高いほうより、さらにどれだけ高く上がるか。遠くへ跳ぶほど高く跳ぶ(斜め45度に跳び出したときの高さ)。
	// 上に空きが無ければ、その分低く跳ぶ。ただし、飛んでいる時間が短くなって横に速くなりすぎない(LEAP_MAX_SPEEDを超えない)だけの高さ(low)は取る。
	// なので、上のほうにある同じくらいの高さの遠くへ跳ぶときは、画面(ウインドウ)の上へ出ることがある
	const room = top + Math.min(0, fromY) - s - b.top;
	const k = Math.abs(fromX) / LEAP_MAX_SPEED * Math.sqrt(g / 2);
	const drop = Math.abs(fromY);
	const low = Math.max(s * 0.5, k * k > drop ? ((k * k - drop) / (2 * k)) ** 2 : 0);
	const lift = clamp(Math.abs(fromX) * 0.25, low, Math.max(low, room)) + Math.max(0, -fromY);
	const duration = arcDuration(fromY, lift, g);
	m.leap = { side, fromX, fromY, lift, duration };
	m.dir = side;
	m.floor = null;
	// 伸び上がる
	kick(m, -2.5);
	setState(m, 'leap', now, duration);
}

/**
 * 食べ物を足場に乗せておく。足場が消えたら消す。
 * 食べ手がいなくなって残った食べ物は、手の空いている近くの子に食べに来てもらう。誰も来られない・来ないまま時間が過ぎたら、しぼんで消える
 */
function updateFoods(now: number) {
	for (const f of foods.value) {
		const b = boundsOfWin(f.win);
		const top = topOf(f.floor, f.x + f.size / 2, b);
		if (top == null || (f.win != null && !f.win.isConnected) || (f.leaving != null && now - f.leaving >= FOOD_FADE)) {
			removeFood(f);
			continue;
		}
		f.y = top - f.size;
		// 消えていく途中・食べ手がいる・食べ手がいなくなったばかり(まだ誰も気付いていない)
		if (f.leaving != null || now < f.freeAt || mascots.value.some(m => m.food === f)) continue;
		if (now - f.bornAt > FOOD_LIFETIME || eatSpot(f, 1, b) == null || !mascots.value.some(m => m.state === 'drag' || m.win === f.win)) {
			// 時間が過ぎた・そばに立てる所が無くなった・食べに来られる子がいない(同じ場所に誰もいない。つままれている子は、近くで離してもらえるかもしれないので待つ)
			f.leaving = now;
			continue;
		}
		const taker = findTaker(f, now);
		if (taker != null) goEat(taker, f, now);
	}
}

function renderFoods(now: number) {
	for (const f of foods.value) {
		const el = foodEls.get(f.id);
		if (el == null) continue;
		// 食べられた分だけ小さくなる。誰も食べに来なかったら、しぼんで消える
		const fade = f.leaving != null ? clamp(1 - (now - f.leaving) / FOOD_FADE, 0, 1) : 1;
		el.style.transform = `translate3d(${f.x}px, ${f.y}px, 0) scale(${(1 - f.eaten * 0.7) * fade})`;
		const winZ = f.win != null && f.win.isConnected ? Number(f.win.style.zIndex) : NaN;
		const z = Number.isFinite(winZ) ? String(winZ + 1) : '';
		if (el.style.zIndex !== z) el.style.zIndex = z;
	}
}
//#endregion

/**
 * ウインドウに入った・出たかを決める。ウインドウの中に入ったら、出るのはつまんで外で離したときか、ウインドウが閉じたときだけ
 * (ウインドウの中では、ウインドウの下の端が床、左右の端が壁になり、ウインドウの後ろに回らない)
 */
function updateWindow(m: Mascot, now: number) {
	if (m.win != null && (!m.win.isConnected || m.win.getBoundingClientRect().width === 0)) {
		// ウインドウが閉じた
		m.win = null;
		m.hopFloor = null;
		if (m.state !== 'drag') {
			m.floor = null;
			m.wall = null;
			setState(m, 'fall', now);
		}
		return;
	}
	if (m.state === 'drag') {
		m.win = windowAtCenter(m);
		return;
	}
	// 投げられて飛び込んだ先がウインドウなら、中に入る(歩いて落ちただけのときは入らない。ウインドウの後ろを歩いていて、急に手前へ出てこないように)
	if (m.state === 'fall' && m.thrown) {
		const win = windowAtCenter(m);
		if (win != null) m.win = win;
	}
}

function frameOf(m: Mascot, now: number): Frame {
	switch (m.state) {
		// 跳ねている間は伸びた姿、足場の上では縮んだ姿
		case 'walk':
		case 'seek': return m.gait < STEP_AIR ? '1' : '2';
		// もぐもぐ
		case 'eat': return Math.floor(now / 160) % 2 === 0 ? '1' : '2';
		case 'climb': return m.gait < CLIMB_STEP_REACH ? '1-back' : '2-back';
		case 'look': return '2-back';
		// 空中・つままれている間は伸びた姿
		case 'fall':
		case 'mount':
		case 'leap':
		case 'drag': return '1';
		// 止まっているときは縮んだ姿
		default: return '2';
	}
}

/** 着地する。勢いよく落ちてきたら、少し跳ね返ってから落ち着く */
function land(m: Mascot, landing: { top: number; floor: Element | null }, now: number) {
	const impact = m.vy;
	m.y = landing.top - size.value;
	m.entering = false;
	kick(m, Math.min(8, impact / 150));
	if (impact > BOUNCE_SPEED && m.bounces < BOUNCE_MAX && m.variant !== 'ghost') {
		m.bounces++;
		m.vy = -impact * BOUNCE_RATE;
		m.vx *= 0.5;
		return;
	}
	m.floor = landing.floor;
	m.vx = 0;
	m.vy = 0;
	m.thrown = false;
	m.noticeAt = now + random(LAND_NOTICE_MIN, LAND_NOTICE_MAX);
	setState(m, 'idle', now, random(400, 1200));
}

function update(m: Mascot, dt: number, now: number) {
	const s = size.value;
	const speed = s * 0.7 * m.pace;
	if (m.state === 'drag') {
		// つまんでいる手の速さ。揺れ方と、離したときに投げる速さになる
		[m.vx, m.vy] = dragVelocity(m, now);
		if (Math.abs(m.vx) > 60) m.dir = m.vx > 0 ? 1 : -1;
		return;
	}

	const b = boundsOf(m);
	const minX = b.left;
	const maxX = Math.max(b.left, b.right - s);
	if (m.state === 'climb' && m.wall == null) {
		// 画面・ウインドウの端を登っている間は、端に付いたまま(画面の広さが変わったり、ウインドウが動いたりしても、宙に浮かない)
		m.x = m.wallSide === 1 ? maxX : minX;
	} else if (m.state !== 'mount' && m.state !== 'climb') {
		// ウインドウを動かしたときなどに、はみ出したら中へ戻す(壁に張り付いている・跳び乗っている間は、壁や乗る先に合わせる)
		m.x = clamp(m.x, minX, maxX);
	}

	switch (m.state) {
		case 'fall': {
			// おばけは、ふわっと落ちる
			const floaty = m.variant === 'ghost' ? GHOST_FLOAT : 1;
			if (m.win != null) {
				// 飛び込んでいる途中は、ウインドウの上の端を越えて中へ入るまで待つ
				if (m.entering && m.y >= b.top) m.entering = false;
				if (!m.entering && m.y < b.top) {
					// ウインドウの上の端に頭をぶつけたら、上向きの勢いは無くなる(勢いが残っていると、落ち始めるまで上の端に張り付いて見える)
					m.y = b.top;
					m.vy = Math.max(0, m.vy);
				}
			}
			const prevBottom = m.y + s;
			m.vy = Math.min(MAX_FALL_SPEED * floaty, m.vy + gravityOf(m) * dt);
			m.x += m.vx * dt;
			m.y += m.vy * dt;

			// 横向きに飛んでいるときに壁(端・投稿やパネルの横の辺)にぶつかったら、しがみついて登る(上の端より上を飛んでいる間は、しがみつかない)
			const canGrab = now >= m.climbCooldownUntil && Math.abs(m.vx) >= GRAB_SPEED && m.y > b.top;
			if (m.x < minX || m.x > maxX) {
				const side = m.x < minX ? -1 : 1;
				m.x = clamp(m.x, minX, maxX);
				if (canGrab) {
					m.dir = side;
					m.vx = 0;
					m.vy = 0;
					startClimb(m, null, side, now);
					return;
				}
				m.vx = -m.vx * 0.5;
			} else if (canGrab) {
				m.dir = m.vx > 0 ? 1 : -1;
				const wall = findWall(m, b, m.dir === 1 ? m.x + s : m.x);
				if (wall != null) {
					alignX(m, m.dir === 1 ? wall.edge - s : wall.edge);
					m.vx = 0;
					m.vy = 0;
					startClimb(m, wall.el, m.dir, now);
					return;
				}
			}
			if (m.vy > 0) {
				const landing = findLanding(m, b, prevBottom, m.y + s);
				if (landing != null) land(m, landing, now);
			}
			return;
		}

		case 'climb': {
			// 伸びて上へ進み、縮んで止まる、をくり返して登る
			m.y -= s * 0.42 * CLIMB_STEP_DURATION * advance(m, dt, CLIMB_STEP_DURATION / m.pace, CLIMB_STEP_REACH);
			if (m.wall != null) {
				const rect = m.wall.getBoundingClientRect();
				// 壁が消えた
				if (!m.wall.isConnected || rect.width === 0) {
					jumpOff(m, b, now);
					return;
				}
				// スクロールなどで壁が動いたら、張り付いたまま一緒に動く
				if (m.wallTop != null) m.y += rect.top - m.wallTop;
				m.wallTop = rect.top;
				// 壁ごと、いる場所(画面・ウインドウ)の下へ出ていった・壁の下の端より下になった
				if (m.y + s > b.bottom || rect.bottom < m.y + s / 2) {
					m.y = Math.min(m.y, b.bottom - s);
					jumpOff(m, b, now);
					return;
				}
				m.x = clamp(m.wallSide === 1 ? rect.left - s : rect.right, minX, maxX);
				// 上の辺から体が半分ほど出たら、その上(壁の端)へ跳び乗って、内側へ歩き出す。
				// 上の辺が画面・ウインドウの上の端に近くて、乗っても体がおさまらないとき(topOf)は、乗らずに登り続けて、上の端で落ちる
				if (rect.top >= b.top + s && m.y + s * (1 - MOUNT_PEEK) <= rect.top) {
					const above = findWallAbove(m, b, rect);
					if (above == null) {
						mountOnto(m, m.wall, m.wallSide === 1 ? 0 : rect.width - s, m.wallSide, now);
						return;
					}
					// すぐ上に同じ辺の足場が続いていれば、そのまま登り続けて、上の足場へ移る
					if (m.y + s <= rect.top) {
						m.wall = above;
						m.wallTop = above.getBoundingClientRect().top;
						return;
					}
				}
			}
			if (m.win != null) {
				// ウインドウの中で、ふち(ウインドウの上の辺)から体が半分ほど出たら、ふちの上へ跳び乗って外へ出る。
				// ふちが画面の上の端に近い(最大化している・上のほうへ寄せているなど)ときは、乗っても体がおさまらない(topOf)ので、中で落ちる
				const rim = windowBodyOf(m.win).getBoundingClientRect().top;
				if (rim >= s) {
					if (m.y + s * (1 - MOUNT_PEEK) <= rim) {
						climbOut(m, now);
					} else if (now >= m.until && m.y > rim) {
						// 登るのに飽きたら落ちる。ふちから顔を出しているときは、登りきる
						jumpOff(m, b, now);
					}
					return;
				}
			}
			// 上まで登るか、登るのに飽きたら、壁から離れて落ちる
			if (m.y <= b.top || now >= m.until) jumpOff(m, b, now);
			return;
		}

		case 'mount': {
			const mount = m.mount;
			const rect = mount != null && mount.floor.isConnected ? mount.floor.getBoundingClientRect() : null;
			if (mount == null || rect == null || rect.width === 0) {
				// 乗る先が消えた
				m.vx = 0;
				m.vy = 0;
				setState(m, 'fall', now);
				return;
			}
			// 跳び始めた所から、乗る先より少し高い所まで上がって、乗る先の上へ下りる(投げ上げたときと同じ曲線)
			const p = clamp(1 - (m.until - now) / mount.duration, 0, 1);
			m.x = rect.left + mount.fromX + (mount.toX - mount.fromX) * p;
			m.y = rect.top - s + arcY(mount.fromY, s * MOUNT_LIFT, p);
			if (p >= 1) {
				// ウインドウのふちに乗ったら、そのウインドウの外へ出たことになる
				if (m.win != null && windowOfBody(mount.floor) === m.win) {
					m.win = null;
					m.climbCooldownUntil = now + 3000;
				}
				m.floor = mount.floor;
				m.y = rect.top - s;
				// 着地で、少しつぶれる
				kick(m, 1.8);
				setState(m, 'walk', now, random(1500, 4000));
			}
			return;
		}

		case 'leap': {
			const f = m.food;
			const leap = m.leap;
			const top = f != null && foods.value.includes(f) ? topOf(f.floor, f.x + f.size / 2, b) : null;
			const spot = f != null && leap != null ? eatSpot(f, leap.side, b) : null;
			if (f == null || leap == null || top == null || spot == null) {
				// 食べ物が無くなった(足場ごと消えたなど)・食べ物のそばに立てなくなった。跳んでいた勢いのまま落ちる
				setState(m, 'fall', now);
				return;
			}
			const p = clamp(1 - (m.until - now) / leap.duration, 0, 1);
			const g = gravityOf(m);
			m.x = spot + leap.fromX * (1 - p);
			m.y = top - s + arcY(leap.fromY, leap.lift, p);
			// 速さも合わせておく(傾き・伸び方に使う。途中で落ちるときは、この速さのまま落ちる)
			m.vx = -leap.fromX / leap.duration * 1000;
			m.vy = g * p * leap.duration / 1000 - Math.sqrt(2 * g * (leap.fromY + leap.lift));
			if (p >= 1) {
				// 着地で、落ちてきた勢いの分つぶれる。あとは、すぐそばの食べ物を食べる
				m.floor = f.floor;
				kick(m, Math.min(8, m.vy / 150));
				m.vx = 0;
				m.vy = 0;
				setState(m, 'seek', now, 15_000);
			}
			return;
		}

		default: {
			const top = floorTop(m, b);
			if (top == null) {
				// 足場が無くなった(スクロールで消えた・足場が動いた)
				m.floor = null;
				m.vx = m.state === 'walk' ? m.dir * speed : 0;
				m.vy = 0;
				m.y = Math.max(m.y, b.top - s);
				setState(m, 'fall', now);
				return;
			}
			m.y = top - s;
			const stepLength = s * 0.7 * STEP_DURATION;

			if (m.state === 'seek' || m.state === 'eat' || m.state === 'crouch') {
				const f = m.food;
				if (f == null || !foods.value.includes(f)) {
					setState(m, 'idle', now, random(800, 1500));
					return;
				}
				if (m.state === 'crouch') {
					// ためたら、食べ物のそばへ跳ぶ
					if (now >= m.until) leapTo(m, f, b, now);
					return;
				}
				const fcx = f.x + f.size / 2;
				const cx = m.x + s / 2;
				if (m.state === 'eat') {
					f.eaten = Math.min(1, 1 - (m.until - now) / EAT_DURATION);
					if (now >= m.until) {
						// 食べ終わった。うれしくて少し跳ねる
						removeFood(f);
						m.snackAt = now + random(SNACK_MIN, SNACK_MAX);
						m.vx = 0;
						m.vy = -random(200, 300);
						leaveFloor(m);
						kick(m, -2);
						setState(m, 'fall', now);
					}
					return;
				}
				if (Math.abs(fcx - cx) <= s * EAT_REACH) {
					face(m, fcx >= cx ? 1 : -1);
					// ほかの子の食べかけなら、残りを食べる
					setState(m, 'eat', now, EAT_DURATION * (1 - f.eaten));
					return;
				}
				// 急いで(歩くより速いテンポで)食べに行く
				face(m, fcx > cx ? 1 : -1);
				m.x = clamp(m.x + m.dir * stepLength * advance(m, dt, STEP_DURATION / (1.3 * m.pace), STEP_AIR), minX, maxX);
				m.lift = hopLift(m);
				// たどり着けなかった・食べ物のそばに立てなくなった(画面が狭くなった・ウインドウが横へ動いたなど)ら、あきらめる
				if (now >= m.until || eatSpot(f, m.dir, b) == null) {
					removeFood(f);
					m.snackAt = now + random(SNACK_MIN, SNACK_MAX);
				}
				return;
			}

			// ときどき、近くに食べ物が出てくる(ここまで来るのは、止まっている・歩いている・振り返っているときだけ)
			if (now >= m.snackAt) {
				m.snackAt = now + random(SNACK_MIN, SNACK_MAX);
				spawnFood(m, b, now);
				// 出せたら、食べに行く
				if (m.food != null) return;
			}

			// 止まっているときに、マウスが近くで動いたら、そっちを向く
			if (m.state === 'idle' && now - pointer.movedAt < 3000) {
				const dx = pointer.x - (m.x + s / 2);
				const dy = pointer.y - (m.y + s / 2);
				if (Math.abs(dx) > s * 0.6 && Math.hypot(dx, dy) < s * 4) face(m, dx > 0 ? 1 : -1);
			}

			if (m.state === 'walk') {
				const dx = m.dir * stepLength * advance(m, dt, STEP_DURATION / m.pace, STEP_AIR);
				m.lift = hopLift(m);
				// 縮んで止まっている間は進まないので、行き先を調べない
				if (dx !== 0) {
					// 足場の端まで来たら、ぴょんと飛び降りるか、引き返す
					if (m.floor != null && topOf(m.floor, m.x + dx + s / 2, b) == null) {
						if (Math.random() < 0.5) {
							hopOff(m, speed, now);
						} else {
							turnAround(m);
							setState(m, 'idle', now, random(300, 900));
						}
						return;
					}

					m.x += dx;
					const frontNew = m.dir === 1 ? m.x + s : m.x;
					const canClimb = now >= m.climbCooldownUntil;
					if (m.x <= minX || m.x >= maxX) {
						// 端(画面の端・ウインドウの中の端)
						m.x = clamp(m.x, minX, maxX);
						if (canClimb && Math.random() < 0.5) {
							startClimb(m, null, m.x <= minX ? -1 : 1, now);
							return;
						}
						turnAround(m);
					} else {
						// 投稿・パネルの横の辺
						const wall = findWall(m, b, frontNew);
						if (wall != null) {
							alignX(m, m.dir === 1 ? wall.edge - s : wall.edge);
							if (canClimb && Math.random() < 0.6) {
								startClimb(m, wall.el, m.dir, now);
								return;
							}
							turnAround(m);
						}
					}

					// ほかのマスコットと鉢合わせしたら、あいさつする
					if (now >= m.greetAt) {
						const friend = findFriend(m, now);
						if (friend != null) {
							greet(m, friend, now);
							return;
						}
					}
				}

				// 歩いているのに動けていなければ、向きを変えて休む
				if (now - m.stuckCheckAt > 1500) {
					if (Math.abs(m.x - m.stuckCheckX) < 2) {
						turnAround(m);
						setState(m, 'idle', now, random(800, 1500));
					}
					m.stuckCheckX = m.x;
					m.stuckCheckAt = now;
				}
			}
			if (now >= m.until) chooseNext(m, now);
		}
	}
}

/** 見た目の揺れ(つぶれ具合・傾き・浮き)を進める */
function animate(m: Mascot, dt: number, now: number) {
	let squashTarget = 0;
	let tiltTarget = 0;
	if (m.state === 'fall' || m.state === 'leap') {
		// 速く飛んでいるほど伸びて、進む向きへ傾く
		squashTarget = -Math.min(0.14, Math.abs(m.vy) / 6000);
		tiltTarget = clamp(m.vx * (m.thrown ? 0.03 : 0.02), -28, 28);
	} else if (m.state === 'crouch') {
		// 跳ぶ前に、縮んでためる
		squashTarget = 0.12;
	} else if (m.state === 'mount') {
		// 少し伸びて、跳び乗る向きへ前のめりになる
		squashTarget = -0.06;
		tiltTarget = m.dir * 6;
	} else if (m.state === 'drag') {
		// ぶら下がって少し伸び、動かした向きと反対に体が流れる
		squashTarget = -0.07;
		tiltTarget = clamp(m.vx * 0.035, -40, 40);
	}
	[m.squash, m.squashV] = spring(m.squash, m.squashV, squashTarget, SQUASH_STIFFNESS, SQUASH_DAMPING, dt);
	m.squash = clamp(m.squash, -0.3, 0.4);
	[m.tilt, m.tiltV] = spring(m.tilt, m.tiltV, tiltTarget, TILT_STIFFNESS, TILT_DAMPING, dt);

	// 歩くのをやめたら、ジャンプの途中でも、すっと足場へ下りる
	if (m.state !== 'walk' && m.state !== 'seek') m.lift *= Math.exp(-dt * 30);

	// 壁の辺へ合わせた分の横のずれを、すっと無くす
	if (m.slide !== 0) {
		m.slide *= Math.exp(-dt * 16);
		if (Math.abs(m.slide) < 0.05) m.slide = 0;
	}

	// おばけは、足場の少し上でふわふわ浮く(飛んでいる・つままれている・登っている間は浮かせない)
	const floating = m.variant === 'ghost' && m.state !== 'fall' && m.state !== 'leap' && m.state !== 'drag' && m.state !== 'climb';
	const hoverTarget = floating ? size.value * (0.06 + 0.035 * Math.sin(now / 420 + m.id * 1.7)) : 0;
	m.hover += (hoverTarget - m.hover) * (1 - Math.exp(-dt * 10));
}

function render(m: Mascot, now: number) {
	const el = els.get(m.id);
	if (el == null) return;
	const s = size.value;
	const frame = frameOf(m, now);
	const src = `/client-assets/juice-mascot/${m.variant}/${frame}.png`;
	if (m.shownSrc !== src) {
		el.src = src;
		m.shownSrc = src;
	}
	const shift = SPRITE_SHIFT[m.variant][frame === '1' || frame === '1-back' ? 'tall' : 'flat'];
	// 止まっているときは、ゆっくり息をする
	const breath = m.state === 'idle' || m.state === 'look' ? 0.015 * Math.sin(now / 540 + m.id * 2.1) : 0;
	const squash = m.squash + breath;
	// 元の画像は左を向いているので、右へ進むときに反転する。登っているときは後ろ姿なので向きを変えない
	const flip = m.state === 'climb' ? 1 : -m.dir;
	// 登っているときは、壁にくっつける(体のまわりの余白の分)
	const cling = m.state === 'climb' ? m.wallSide * s * 0.05 : 0;
	let transform = `translate3d(${(m.x + cling + m.slide).toFixed(2)}px, ${(m.y - m.lift - m.hover).toFixed(2)}px, 0)`;
	if (Math.abs(m.tilt) > 0.05) {
		transform += m.pivotX !== 0 || m.pivotY !== 0
			? ` translate(${m.pivotX.toFixed(2)}px, ${m.pivotY.toFixed(2)}px) rotate(${m.tilt.toFixed(2)}deg) translate(${(-m.pivotX).toFixed(2)}px, ${(-m.pivotY).toFixed(2)}px)`
			: ` rotate(${m.tilt.toFixed(2)}deg)`;
	}
	// つぶれるときは、そのぶん横に広がる。体の下の真ん中(transform-origin)は動かない
	transform += ` scale(${((1 + squash * 0.5) * flip).toFixed(3)}, ${(1 - squash).toFixed(3)}) translate(${(shift.x * s).toFixed(2)}px, ${(shift.y * s).toFixed(2)}px)`;
	if (m.shownTransform !== transform) {
		el.style.transform = transform;
		m.shownTransform = transform;
	}
	// ウインドウの中にいるときは、そのウインドウのすぐ手前に出す(ウインドウはos.claimZIndexで前に出るたびに変わるので毎回読む)
	const winZ = m.win != null && m.win.isConnected ? Number(m.win.style.zIndex) : NaN;
	const z = Number.isFinite(winZ) ? String(winZ + 1) : '';
	if (el.style.zIndex !== z) el.style.zIndex = z;
}

let raf: number | null = null;
let last = 0;

function tick(now: number) {
	const elapsed = now - last;
	last = now;
	// タブを戻したときなどに、一度に大きく進まないようにする
	const dt = clamp(elapsed / 1000, 0, 0.05);
	// 長く止まっていたあとは、全員が同時に食べ物を出さないよう、出る時刻をずらし直す
	if (elapsed > LONG_PAUSE) {
		for (const m of mascots.value) m.snackAt = Math.max(m.snackAt, now + random(SNACK_FIRST_MIN, SNACK_FIRST_MAX));
	}
	updateGround(now);
	// 先に全部の動きを決めてから(画面の読み取り)、まとめて画面に出す(書き込み)。1匹ずつ交互にやると、そのたびにブラウザが配置を計算し直す
	for (const m of mascots.value) {
		// 先にウインドウを見る(閉じて消えたウインドウの中にいるつもりのまま動かさないように)
		updateWindow(m, now);
		update(m, dt, now);
		animate(m, dt, now);
	}
	updateFoods(now);
	for (const m of mascots.value) render(m, now);
	renderFoods(now);
}

function loop(now: number) {
	// 先に次の回を頼んでおく(下でエラーが出ても、止まったままにならないように)
	raf = window.requestAnimationFrame(loop);
	try {
		tick(now);
	} catch (err) {
		// 思わぬエラーが出たら、上から出し直す。くり返すようなら、しまう(動かない絵が残ると、その下にあるものを押せなくなる)
		console.error(err);
		// 前のエラーから長く経っていたら、数え直す(たまに出るだけのエラーが、開いている間に積み重なって、しまわれることがないように)
		if (now - lastFailureAt > FAILURE_WINDOW) failures = 0;
		lastFailureAt = now;
		failures++;
		if (failures >= MAX_FAILURES) hidden.value = true;
		else rebuild();
	}
}

function start() {
	if (raf != null) return;
	// 止まっていた時間は、次のtickで見る(初めてのときだけ、今から数え始める)
	if (last === 0) last = performance.now();
	raf = window.requestAnimationFrame(loop);
}

function stop() {
	if (raf != null) window.cancelAnimationFrame(raf);
	raf = null;
}

//#region つまんで投げる

/** 傾きの中心を変える(見た目の位置は変えない) */
function setPivot(m: Mascot, px: number, py: number) {
	const rad = m.tilt * Math.PI / 180;
	const cos = Math.cos(rad);
	const sin = Math.sin(rad);
	// 中心pで傾けた見た目は「位置 + p - 回したp」だけずれるので、中心を変えた分を位置で打ち消す
	m.x += (m.pivotX - (m.pivotX * cos - m.pivotY * sin)) - (px - (px * cos - py * sin));
	m.y += (m.pivotY - (m.pivotX * sin + m.pivotY * cos)) - (py - (px * sin + py * cos));
	m.pivotX = px;
	m.pivotY = py;
}

/**
 * 手の通った所から、速さ(px/s)を出す。idleは、最後に手が動いてから経った時間(ms)で、長ければ止めているとみなして0。
 * 速さは、手が動いた時刻(at)で測る。画面が重いと、動いた知らせは遅れてまとめて届くので、届いた時刻で測ると、投げたのに遅く出てしまう
 */
function velocityOf(samples: DragSample[], idle: number): [number, number] {
	if (idle > THROW_STILL) return [0, 0];
	const newest = samples[samples.length - 1];
	// 手が動いた時刻で測れないとき(どの動きも同じ時刻になっているなど)だけ、届いた時刻で測る
	for (const clock of ['at', 't'] as const) {
		let oldest = samples.find(p => newest[clock] - p[clock] <= THROW_WINDOW) ?? newest;
		if (oldest === newest && samples.length >= 2) oldest = samples[samples.length - 2];
		const span = newest[clock] - oldest[clock];
		if (span >= 4) return [(newest.x - oldest.x) / span * 1000, (newest.y - oldest.y) / span * 1000];
	}
	return [0, 0];
}

/** そのマスコットをつまんでいる手(つままれていなければnull) */
function dragOf(m: Mascot): Drag | null {
	for (const drag of drags.values()) {
		if (drag.m === m) return drag;
	}
	return null;
}

/** つまんでいる手(マウス・指)の、今の速さ(px/s)。止めていれば0 */
function dragVelocity(m: Mascot, now: number): [number, number] {
	const drag = dragOf(m);
	if (drag == null) return [0, 0];
	const samples = drag.samples;
	return velocityOf(samples, now - samples[samples.length - 1].t);
}

function onPointerDown(m: Mascot, ev: PointerEvent) {
	// 左ボタン(指・ペンは、触れたとき)だけ。もうつままれている子と、ほかの子をつまんでいる手は、相手にしない
	if (ev.button !== 0 || dragOf(m) != null || drags.has(ev.pointerId)) return;
	ev.preventDefault();
	try {
		// 画面の外まで動かしても、動かした・離した知らせが届くようにする
		els.get(m.id)?.setPointerCapture(ev.pointerId);
	} catch {
		// もう離されている手は、つかまえておけない。つまんだことにはなるが、次に動かしたときに、ボタンが離れているのを見て離す(onPointerMove)
	}
	const now = performance.now();
	const s = size.value;
	// 見た目だけの横のずれが残っていたら、本当の位置へ移す(つまんだ所と、画面に出ている体がずれないように)
	m.x += m.slide;
	m.slide = 0;
	m.vx = 0;
	m.vy = 0;
	leaveFloor(m);
	m.wall = null;
	setState(m, 'drag', now);
	// つまんだ所を中心に、ぶら下がって揺れる。飛んでいる途中でつまむと傾いているので、傾く前の体の中での場所に直す
	const rad = m.tilt * Math.PI / 180;
	const gx = ev.clientX - m.x - s / 2;
	const gy = ev.clientY - m.y - s;
	setPivot(m, clamp(gx * Math.cos(rad) + gy * Math.sin(rad), -s / 2, s / 2), clamp(-gx * Math.sin(rad) + gy * Math.cos(rad), -s, 0));
	kick(m, -3);
	const drag: Drag = {
		m,
		pointerId: ev.pointerId,
		dx: ev.clientX - m.x,
		dy: ev.clientY - m.y,
		startX: ev.clientX,
		startY: ev.clientY,
		moved: false,
		samples: [{ t: now, at: ev.timeStamp, x: ev.clientX, y: ev.clientY }],
		mouse: ev.pointerType === 'mouse',
		longPressTimer: null,
	};
	if (drags.size === 0) {
		window.addEventListener('pointermove', onPointerMove);
		window.addEventListener('pointerup', onPointerUp);
		window.addEventListener('pointercancel', onPointerUp);
	}
	drags.set(ev.pointerId, drag);
	// 指・ペンは、押さえたまま動かさずにいたら、メニューを出す(右クリックの代わり。長押ししてもcontextmenuが来ないブラウザがあるので、自分で数える)
	if (!drag.mouse) {
		drag.longPressTimer = window.setTimeout(() => {
			drag.longPressTimer = null;
			if (drags.get(drag.pointerId) !== drag || drag.moved) return;
			cancelDrag(drag);
			guardTap(drag.pointerId);
			openMenu(m);
		}, LONG_PRESS);
	}
}

function onPointerMove(ev: PointerEvent) {
	// つまんでいる手だけを見る(ほかの指が画面のどこかを触っても、つられて動かない)
	const drag = drags.get(ev.pointerId);
	if (drag == null) return;
	// マウスのボタンが、知らないうちに離されていた(ほかのアプリへ切り替えた先で離したなど)。その場で離したことにする
	if (ev.pointerType === 'mouse' && (ev.buttons & 1) === 0) {
		release(drag, null);
		return;
	}
	const now = performance.now();
	const { m, samples } = drag;
	if (!drag.moved && Math.hypot(ev.clientX - drag.startX, ev.clientY - drag.startY) > (drag.mouse ? POKE_DISTANCE : TOUCH_POKE_DISTANCE)) {
		drag.moved = true;
		// 動かしたら、離した所から落ちる(元の足場へ戻るとは限らない)
		m.hopFloor = null;
	}
	// 画面が重いときは、いくつもの動きが1つにまとめられて届く。まとめられる前の動きも拾う(投げる速さを正しく出すため)
	const moves = typeof ev.getCoalescedEvents === 'function' ? ev.getCoalescedEvents() : [];
	for (const move of moves.length > 0 ? moves : [ev]) samples.push({ t: now, at: move.timeStamp, x: move.clientX, y: move.clientY });
	while (samples.length > 2 && now - samples[0].t > THROW_WINDOW * 1.5) samples.shift();
	m.x = clamp(ev.clientX - drag.dx, 0, viewW() - size.value);
	m.y = clamp(ev.clientY - drag.dy, -size.value / 2, ground - size.value);
}

function onPointerUp(ev: PointerEvent) {
	const drag = drags.get(ev.pointerId);
	if (drag != null) release(drag, ev);
}

/** つまんでいる手を1つ片付ける(マスコットをそのあとどうするかは、呼んだ側で決める) */
function endDrag(drag: Drag): Mascot {
	const m = drag.m;
	drags.delete(drag.pointerId);
	if (drag.longPressTimer != null) window.clearTimeout(drag.longPressTimer);
	drag.longPressTimer = null;
	if (drags.size === 0) removeDragListeners();
	// 傾きの中心を、つまんだ所から体の下へ戻す
	setPivot(m, 0, 0);
	m.entering = false;
	return m;
}

function removeDragListeners() {
	window.removeEventListener('pointermove', onPointerMove);
	window.removeEventListener('pointerup', onPointerUp);
	window.removeEventListener('pointercancel', onPointerUp);
}

/**
 * 手を離した。動かしていなければ、つつかれたことにして跳ねる。動かしていれば、手の速さで投げる。
 * evは、離したときの知らせ(無ければ、止めたまま離したことにする)
 */
function release(drag: Drag, ev: PointerEvent | null) {
	const now = performance.now();
	const { moved, samples } = drag;
	const m = endDrag(drag);
	if (!moved) {
		// つつかれたら、ぴょんと跳ねる
		m.vx = 0;
		m.vy = -random(450, 600);
		kick(m, -3);
	} else {
		// 投げる速さは、離す直前の手の動き。動かしてから止めて離したら0になって、その場で落ちる。
		// 止めていたかどうかも、知らせが届いた時刻ではなく、手を離した時刻と最後に動いた時刻で見る
		const [vx, vy] = ev != null ? velocityOf(samples, ev.timeStamp - samples[samples.length - 1].at) : [0, 0];
		m.vx = clamp(vx, -1500, 1500);
		m.vy = clamp(vy, -1500, 1500);
		m.thrown = true;
	}
	setState(m, 'fall', now);
}

/** つまんだのを、無かったことにする(長押しでメニューを出すとき)。跳ねさせずに、つまんだ所へ下ろす */
function cancelDrag(drag: Drag) {
	// 押さえている間に指が少しずれて、体も付いて動いている。つまんだ所へ戻してから下ろす(下へずれたまま下ろすと、乗っていた足場をすり抜けて落ちる)
	drag.m.x = drag.startX - drag.dx;
	drag.m.y = drag.startY - drag.dy;
	const m = endDrag(drag);
	m.vx = 0;
	m.vy = 0;
	setState(m, 'fall', performance.now());
}

/** つまんでいるマスコットを、全部その場で離す(ほかのウインドウ・アプリへ切り替えた、ドロワーの下になった、など) */
function releaseAll() {
	for (const drag of [...drags.values()]) release(drag, null);
}

/** つまんでいる手を、全部忘れる(マスコットを作り直す・片付けるとき) */
function forgetDrags() {
	for (const drag of drags.values()) {
		if (drag.longPressTimer != null) window.clearTimeout(drag.longPressTimer);
	}
	drags.clear();
	removeDragListeners();
}
//#endregion

//#region メニュー
function openMenu(m: Mascot) {
	if (menuShowing) return;
	menuShowing = true;
	const el = els.get(m.id);
	os.popupMenu([{
		text: i18n.ts._juice.juiceMascotHide,
		icon: 'ti ti-eye-off',
		action: () => {
			hidden.value = true;
		},
	}, {
		text: i18n.ts.settings,
		icon: 'ti ti-settings',
		action: () => {
			mainRouter.push('/settings/juice');
		},
	}], el).then(() => {
		menuShowing = false;
		// メニュー(MkModal)は、閉じるときに、出した元の要素へ pointer-events: auto を直に書いていく。
		// 残しておくと、ファイルなどをドラッグしている間の素通し(.passThrough)が、この子にだけ効かなくなる
		el?.style.removeProperty('pointer-events');
	});
}

function onContextMenu(m: Mascot) {
	// 長押し・Ctrlを押しながらのクリックでは、メニューより先に、つまんだことになっている。動かしていなければ、つまむのをやめてメニューを出す
	const drag = dragOf(m);
	if (drag != null) {
		// つまんで動かしている最中は、メニューを出さない
		if (drag.moved) return;
		cancelDrag(drag);
		if (!drag.mouse) guardTap(drag.pointerId);
	}
	openMenu(m);
}

const TAP_EVENTS = ['mousedown', 'mouseup', 'click', 'contextmenu'] as const;

/**
 * 長押しでメニューを出すと、押さえている指の下に、メニュー(と後ろの幕)が来る。そのまま指を離すと、ブラウザによっては、そこをタップしたことになって、
 * 出したばかりのメニューが閉じたり、項目を選んだことになったりする。その指が離れて少し経つか、次に何かが押されるまで、タップで出る知らせを捨てる
 */
function guardTap(pointerId: number) {
	unguardTap();
	guarded = { pointerId, timer: null };
	for (const type of TAP_EVENTS) window.addEventListener(type, onGuardedTap, true);
	window.addEventListener('pointerdown', unguardTap, true);
	window.addEventListener('pointerup', onGuardedLift, true);
	window.addEventListener('pointercancel', onGuardedLift, true);
}

function unguardTap() {
	if (guarded == null) return;
	if (guarded.timer != null) window.clearTimeout(guarded.timer);
	guarded = null;
	for (const type of TAP_EVENTS) window.removeEventListener(type, onGuardedTap, true);
	window.removeEventListener('pointerdown', unguardTap, true);
	window.removeEventListener('pointerup', onGuardedLift, true);
	window.removeEventListener('pointercancel', onGuardedLift, true);
}

function onGuardedLift(ev: PointerEvent) {
	if (guarded == null || ev.pointerId !== guarded.pointerId || guarded.timer != null) return;
	// タップの知らせは、指が離れた知らせより少し遅れて届く
	guarded.timer = window.setTimeout(unguardTap, TAP_GUARD);
}

function onGuardedTap(ev: Event) {
	// プログラムから出したクリックは、指とは関係ないので通す
	if (!ev.isTrusted) return;
	ev.preventDefault();
	ev.stopImmediatePropagation();
}
//#endregion

//#region 下にあるものへ渡す
/** 外側のものがその向きへスクロールできるか(overflowの値で決まる)。画面そのものは、何も指定していなくてもスクロールできる */
function scrollsBy(overflow: string, isViewport: boolean): boolean {
	return overflow === 'auto' || overflow === 'scroll' || overflow === 'overlay' || (isViewport && overflow === 'visible');
}

/**
 * マスコットの上でホイールを回したら、下にあるものをスクロールする。
 * マスコットは position: fixed なので、そのままでは、マウスがマスコットの上にある間だけ、スクロールが効かなくなる
 */
function onWheel(ev: WheelEvent) {
	// 拡大・縮小(Ctrlを押しながらのホイール、トラックパッドのピンチ)は、ブラウザに任せる
	if (ev.ctrlKey) return;
	const under = window.document.elementsFromPoint(ev.clientX, ev.clientY).find(el => !isMascotEl(el));
	if (under == null) return;
	ev.preventDefault();
	// 下にあるものが、自分でホイールを見ていることがある(ヘッダーのタブ・デッキのカラムの見出しの横スクロールなど)。同じ知らせを送って、そちらで済んだら何もしない
	const forwarded = new WheelEvent('wheel', {
		bubbles: true,
		cancelable: true,
		composed: true,
		view: window,
		clientX: ev.clientX,
		clientY: ev.clientY,
		screenX: ev.screenX,
		screenY: ev.screenY,
		deltaX: ev.deltaX,
		deltaY: ev.deltaY,
		deltaZ: ev.deltaZ,
		deltaMode: ev.deltaMode,
		shiftKey: ev.shiftKey,
		altKey: ev.altKey,
		metaKey: ev.metaKey,
	});
	if (!under.dispatchEvent(forwarded)) return;

	// 行・ページ単位で届いたときは、pxに直す
	const unit = ev.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : ev.deltaMode === WheelEvent.DOM_DELTA_PAGE ? viewH() : 1;
	let dx = ev.deltaX * unit;
	let dy = ev.deltaY * unit;
	// Shiftを押しながら回したら、横へスクロールする(ブラウザによっては、縦のまま届く)
	if (ev.shiftKey && dx === 0) [dx, dy] = [dy, 0];

	// 下にあるものを包んでいるもののうち、その向きへスクロールできる、いちばん内側のものをスクロールする(ブラウザがふだんやっているのと同じ)
	const viewport = window.document.scrollingElement;
	for (let el: Element | null = under; el != null; el = el.parentElement) {
		const overflowsX = el.scrollWidth > el.clientWidth;
		const overflowsY = el.scrollHeight > el.clientHeight;
		if (!overflowsX && !overflowsY) continue;
		const style = window.getComputedStyle(el);
		const canX = dx !== 0 && overflowsX && scrollsBy(style.overflowX, el === viewport);
		const canY = dy !== 0 && overflowsY && scrollsBy(style.overflowY, el === viewport);
		if (!canX && !canY) continue;
		const left = el.scrollLeft;
		const top = el.scrollTop;
		el.scrollBy({ left: canX ? dx : 0, top: canY ? dy : 0, behavior: 'instant' });
		if (el.scrollLeft !== left || el.scrollTop !== top) return;
		// 端まで来ていて動かなかった。外側へスクロールを伝えない設定(overscroll-behavior)なら、ここで止める
		if ((canX && style.overscrollBehaviorX !== 'auto') || (canY && style.overscrollBehaviorY !== 'auto')) return;
	}
}

function onDragEnter() {
	passThrough.value = true;
}

function onDragEnd() {
	passThrough.value = false;
}
//#endregion

function onAnyPointerMove(ev: PointerEvent) {
	// ドラッグしている間は、この知らせは来ない。来たなら、ドラッグは終わっている(画面の外で離した・やめたときは、dropもdragendも来ない)
	if (passThrough.value) passThrough.value = false;
	// 指(タッチ)は離すと居なくなるので、マウスだけ見る
	if (ev.pointerType !== 'mouse') return;
	pointer.x = ev.clientX;
	pointer.y = ev.clientY;
	pointer.movedAt = performance.now();
}

function onResize() {
	for (const m of mascots.value) {
		m.x = Math.min(Math.max(0, m.x), Math.max(0, viewW() - size.value));
	}
}

watch([count, () => prefer.r.juiceMascotVariant.value], rebuild);

watch(paused, (p) => {
	if (p) {
		// 隠れている間に、つまんだままにならないようにする
		releaseAll();
		stop();
	} else {
		start();
	}
});

onMounted(() => {
	rebuild();
	updateGround(performance.now());
	if (!paused.value) start();
	window.addEventListener('resize', onResize);
	window.addEventListener('blur', releaseAll);
	window.addEventListener('pointermove', onAnyPointerMove, { passive: true });
	window.addEventListener('dragenter', onDragEnter, true);
	window.addEventListener('dragend', onDragEnd, true);
	window.addEventListener('drop', onDragEnd, true);
});

onBeforeUnmount(() => {
	stop();
	forgetDrags();
	unguardTap();
	window.removeEventListener('resize', onResize);
	window.removeEventListener('blur', releaseAll);
	window.removeEventListener('pointermove', onAnyPointerMove);
	window.removeEventListener('dragenter', onDragEnter, true);
	window.removeEventListener('dragend', onDragEnd, true);
	window.removeEventListener('drop', onDragEnd, true);
});
</script>

<style lang="scss" module>
.root {
	// 1匹ずつ手前・奥を変えられるよう、ここでは重なりの順を作らない(マスコットそれぞれがposition: fixed)
	pointer-events: none;
}

.food {
	position: fixed;
	top: 0;
	left: 0;
	z-index: 400000;
	display: flex;
	align-items: center;
	justify-content: center;
	pointer-events: none;
	will-change: transform;
	transform-origin: 50% 100%;
}

.foodEmoji {
	// 出てくるときに、ぽんと出る
	animation: juiceMascotFoodPop 0.3s ease-out;
}

@keyframes juiceMascotFoodPop {
	0% { transform: scale(0); }
	70% { transform: scale(1.2); }
	100% { transform: scale(1); }
}

.mascot {
	position: fixed;
	top: 0;
	left: 0;
	// 画面の中身より上、メニューやダイアログ・ウインドウ(os.claimZIndexは500000から)より下。ウインドウの中にいるときは、そのウインドウのすぐ手前
	z-index: 400000;
	pointer-events: auto;
	touch-action: none;
	user-select: none;
	-webkit-user-select: none;
	-webkit-touch-callout: none;
	cursor: grab;
	will-change: transform;
	// つぶれる・傾くときの中心は、体の下の真ん中
	transform-origin: 50% 100%;

	&:active {
		cursor: grabbing;
	}
}

// ファイルなどをドラッグしている間は、下にあるものへ素通しにする
.passThrough > .mascot {
	pointer-events: none;
}
</style>
