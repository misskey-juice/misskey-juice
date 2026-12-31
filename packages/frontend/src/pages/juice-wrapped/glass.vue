<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<!-- JUICE: 「JUICE Wrapped」のグラス。中身の割合を層にして、ふちには1日の時計の輪切りをさす -->
<template>
<svg viewBox="-34 -60 244 316" :class="$style.root" aria-hidden="true">
	<defs>
		<clipPath :id="clipId"><path :d="glassPath"/></clipPath>
	</defs>
	<g fill="none" stroke-width="13" stroke-linejoin="round">
		<path :d="glassStrawPath" stroke="#fff"/>
		<path :d="glassStrawPath" :stroke="juiceWrappedSliceColors.straw" stroke-dasharray="9 11"/>
	</g>
	<path :d="glassPath" fill="#fff" fill-opacity="0.25"/>
	<g :clip-path="`url(#${clipId})`">
		<g v-for="layer in layers" :key="layer.index" :class="$style.layer" :style="{ '--i': layer.index }">
			<path :d="layer.path" :fill="juiceWrappedIngredientColors[recipe[layer.index].ingredient]"/>
		</g>
		<path :d="glassShinePath" fill="none" stroke="#fff" stroke-opacity="0.55" stroke-width="8" stroke-linecap="round"/>
	</g>
	<path :d="glassPath" :class="$style.outline"/>
	<MkJuiceSlice v-if="hours.some(count => count > 0)" :hours="hours" x="-30" y="-52" width="112" height="112"/>
</svg>
</template>

<script lang="ts" setup>
import { computed, useId } from 'vue';
import type { JuiceWrappedFlavor } from '@/utility/juice-wrapped.js';
import MkJuiceSlice from '@/components/MkJuiceSlice.vue';
import { getGlassLayers, glassPath, glassShinePath, glassStrawPath } from '@/utility/juice-wrapped-shapes.js';
import { juiceWrappedIngredientColors, juiceWrappedSliceColors } from '@/utility/juice-wrapped.js';

const props = defineProps<{
	/** 下から重ねる順 */
	recipe: JuiceWrappedFlavor['recipe'];
	hours: number[];
}>();

const clipId = useId();
const layers = computed(() => getGlassLayers(props.recipe.map(({ ratio }) => ratio)));
</script>

<style lang="scss" module>
.root {
	display: block;
	overflow: visible;
}

.outline {
	fill: none;
	stroke: var(--jw-ink);
	stroke-width: 5;
	stroke-linejoin: round;
}

// 下の層から順に注ぐ
.layer {
	animation: pour calc(var(--jw-motion) * 0.7s) cubic-bezier(0.3, 0.9, 0.4, 1) both;
	animation-delay: calc(var(--jw-motion) * (0.45s + var(--i) * 0.22s));
}

@keyframes pour {
	from { transform: translateY(250px); }
	to { transform: none; }
}
</style>
