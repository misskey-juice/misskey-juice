<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<!-- JUICE: 果物の輪切り。hoursを渡すと、1日の時計(24個の房。数の多い時間ほど大きい)になる -->
<template>
<svg :viewBox="`0 0 ${SLICE_SIZE} ${SLICE_SIZE}`" :class="$style.root">
	<circle :cx="SLICE_SIZE / 2" :cy="SLICE_SIZE / 2" :r="SLICE_PEEL_RADIUS" :fill="juiceWrappedSliceColors.peel"/>
	<circle :cx="SLICE_SIZE / 2" :cy="SLICE_SIZE / 2" :r="SLICE_PITH_RADIUS" :fill="juiceWrappedSliceColors.pith"/>
	<g :class="$style.segments" stroke-linejoin="round" :stroke-width="hours == null ? 5 : 3">
		<template v-for="(d, i) in segments" :key="i">
			<path v-if="d != null" :d="d" :fill="colorOf(i)" :stroke="colorOf(i)"/>
		</template>
	</g>
	<template v-if="labels">
		<text v-for="label in hourLabels" :key="label.hour" :x="label.x" :y="label.y" :fill="juiceWrappedSliceColors.label" :class="$style.label">{{ label.hour }}</text>
	</template>
</svg>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import { getSliceSegments, plainSliceSegments, SLICE_PEEL_RADIUS, SLICE_PITH_RADIUS, SLICE_SIZE } from '@/utility/juice-wrapped-shapes.js';
import { juiceWrappedSliceColors } from '@/utility/juice-wrapped.js';

const props = defineProps<{
	hours?: number[];
	/** 皮の所に、時刻(0・6・12・18)を書く */
	labels?: boolean;
}>();

const segments = computed(() => props.hours == null ? plainSliceSegments : getSliceSegments(props.hours));
const max = computed(() => props.hours == null ? null : Math.max(...props.hours));

const hourLabels = [
	{ hour: 0, x: 100, y: 8 },
	{ hour: 6, x: 192, y: 100 },
	{ hour: 12, x: 100, y: 192 },
	{ hour: 18, x: 8, y: 100 },
];

function colorOf(index: number): string {
	return max.value != null && props.hours![index] === max.value ? juiceWrappedSliceColors.peak : juiceWrappedSliceColors.pulp;
}
</script>

<style lang="scss" module>
.root {
	display: block;
}

.segments {
	transform-origin: 50% 50%;
}

.label {
	font-size: 9px;
	font-weight: bold;
	text-anchor: middle;
	dominant-baseline: central;
}
</style>
