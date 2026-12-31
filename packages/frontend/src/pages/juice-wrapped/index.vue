<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<!-- JUICE: 「JUICE Wrapped」(1年のふりかえり)。本人の分だけを見られる -->
<template>
<PageWithHeader>
	<div :class="$style.root">
		<XPlayer v-if="state.type === 'ready'" :key="state.data.year" :data="state.data"/>
		<div v-else-if="state.type === 'loading'" :class="$style.loading">
			<MkJuiceSlice :class="[$style.slice, { [$style.spin]: prefer.r.animation.value }]" aria-hidden="true"/>
			<div>{{ i18n.ts._juiceWrapped.loading }}<MkEllipsis/></div>
		</div>
		<MkResult v-else-if="state.type === 'empty'" type="empty" :text="i18n.tsx._juiceWrapped.empty({ year: state.year })">
			<div :class="$style.description">{{ addBreakHints(i18n.ts._juiceWrapped.emptyDescription) }}</div>
		</MkResult>
		<MkResult v-else-if="state.type === 'disabled'" type="empty" :text="i18n.ts._juiceWrapped.disabled"/>
		<MkResult v-else-if="state.type === 'notAvailable'" type="notFound" :text="i18n.ts._juiceWrapped.yearNotAvailable"/>
		<MkError v-else @retry="load()"/>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { shallowRef, watch } from 'vue';
import type * as Misskey from 'misskey-js';
import { timeZone } from '@@/js/intl-const.js';
import XPlayer from './player.vue';
import type { JuiceWrappedData } from '@/utility/juice-wrapped.js';
import MkJuiceSlice from '@/components/MkJuiceSlice.vue';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';
import { prefer } from '@/preferences.js';
import { addBreakHints, hasJuiceWrappedContent, JUICE_WRAPPED_NAME } from '@/utility/juice-wrapped.js';
import { misskeyApi } from '@/utility/misskey-api.js';

const props = defineProps<{
	/** 省略すると、いま見られるいちばん新しい年 */
	year?: string;
}>();

type State =
	| { type: 'loading' | 'disabled' | 'notAvailable' | 'error'; }
	| { type: 'empty'; year: number; }
	| { type: 'ready'; data: JuiceWrappedData; };

const state = shallowRef<State>({ type: 'loading' });
let loadCount = 0;

/** いまのUTCとの差を、「+09:00」の形で返す */
function getUtcOffset(): string {
	const minutes = -new Date().getTimezoneOffset();
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${minutes < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(minutes) / 60))}:${pad(Math.abs(minutes) % 60)}`;
}

async function fetchData(year: number | undefined): Promise<JuiceWrappedData> {
	try {
		return await misskeyApi('i/juice/wrapped', { year, timeZone });
	} catch (err) {
		if ((err as Misskey.api.APIError).code !== 'INVALID_TIME_ZONE') throw err;
		// 名前が新しくて、サーバーがまだ知らないタイムゾーン
		return await misskeyApi('i/juice/wrapped', { year, timeZone: getUtcOffset() });
	}
}

async function fetchState(): Promise<State> {
	const year = props.year == null ? undefined : Number(props.year);
	if (year != null && !Number.isInteger(year)) return { type: 'notAvailable' };

	try {
		const data = await fetchData(year);
		return hasJuiceWrappedContent(data) ? { type: 'ready', data } : { type: 'empty', year: data.year };
	} catch (err) {
		switch ((err as Misskey.api.APIError).code) {
			case 'FUNCTION_DISABLED': return { type: 'disabled' };
			case 'YEAR_NOT_AVAILABLE': return { type: 'notAvailable' };
			default: return { type: 'error' };
		}
	}
}

async function load() {
	const count = ++loadCount;
	state.value = { type: 'loading' };
	const result = await fetchState();
	// 待っている間に、ほかの年を開いていたら使わない
	if (count === loadCount) state.value = result;
}

watch(() => props.year, load, { immediate: true });

definePage(() => ({
	title: state.value.type === 'ready' ? `${JUICE_WRAPPED_NAME} ${state.value.data.year}` : JUICE_WRAPPED_NAME,
	icon: 'ti ti-glass-full',
}));
</script>

<style lang="scss" module>
.root {
	container-type: inline-size;
	box-sizing: border-box;
	display: grid;
	align-items: center;
	justify-items: center;
	// ヘッダーなどを除いた、見えている所いっぱいに広げる
	height: calc(100cqh - (var(--MI-stickyTop, 0px) + var(--MI-stickyBottom, 0px)));
	min-height: 480px;
	padding: 14px;
}

.loading {
	display: grid;
	justify-items: center;
	gap: 20px;
}

.description {
	text-wrap: balance;
	word-break: keep-all;
	overflow-wrap: anywhere;
}

.slice {
	width: 96px;
}

.spin {
	animation: spin 2.4s linear infinite;
}

@keyframes spin {
	to { transform: rotate(360deg); }
}
</style>
