<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<div
	:class="[$style.root]"
	@dragover.stop="onDragover"
	@dragenter="onDragenter"
	@dragleave="onDragleave"
	@drop.stop="onDrop"
>
	<header :class="$style.header">
		<div :class="$style.headerLeft">
			<button v-if="!fixed" :class="$style.cancel" class="_button" @click="cancel"><i class="ti ti-x"></i></button>
			<button ref="accountMenuEl" v-click-anime v-tooltip="i18n.ts.account" class="_button" @click="openAccountMenu">
				<img :class="$style.avatar" :src="(postAccount ?? $i).avatarUrl" style="border-radius: 100%;"/>
			</button>
		</div>
		<div :class="$style.headerRight">
			<!-- JUICE: 下書きを戻して、投稿先がこの投稿フォームのチャンネルと違うものになっているときは、固定の投稿フォームでも投稿先を見せる -->
			<template v-if="!(targetChannel != null && fixed && targetChannel.id === props.channel?.id)">
				<button v-if="targetChannel == null" ref="visibilityButton" v-tooltip="i18n.ts.visibility" :class="['_button', $style.headerRightItem, $style.visibility]" @click="setVisibility">
					<span v-if="visibility === 'public'"><i class="ti ti-world"></i></span>
					<span v-if="visibility === 'home'"><i class="ti ti-home"></i></span>
					<span v-if="visibility === 'followers'"><i class="ti ti-lock"></i></span>
					<span v-if="visibility === 'specified' && !isMutualOnly"><i class="ti ti-mail"></i></span>
					<!-- JUICE: 相互のみ -->
					<span v-if="visibility === 'specified' && isMutualOnly"><i class="ti ti-friends"></i></span>
					<span :class="$style.headerRightButtonText">{{ visibility === 'specified' && isMutualOnly ? i18n.ts._visibility.mutual : i18n.ts._visibility[visibility] }}</span>
				</button>
				<button v-else class="_button" :class="[$style.headerRightItem, $style.visibility]" disabled>
					<span><i class="ti ti-device-tv"></i></span>
					<span :class="$style.headerRightButtonText">{{ targetChannel.name }}</span>
				</button>
			</template>
			<button v-if="visibility !== 'specified'" v-tooltip="i18n.ts._visibility.disableFederation" class="_button" :class="[$style.headerRightItem, { [$style.danger]: localOnly }]" :disabled="targetChannel != null && !channelCanFederate" @click="toggleLocalOnly">
				<span v-if="!localOnly"><i class="ti ti-rocket"></i></span>
				<span v-else><i class="ti ti-rocket-off"></i></span>
			</button>
			<button ref="otherSettingsButton" v-tooltip="i18n.ts.other" class="_button" :class="$style.headerRightItem" @click="showOtherSettings"><i class="ti ti-dots"></i></button>
			<button ref="submitButtonEl" v-click-anime class="_button" :class="$style.submit" :disabled="!canPost" data-testid="post-form-submit" @click="post">
				<div :class="$style.submitInner">
					<template v-if="posted"></template>
					<template v-else-if="posting"><MkEllipsis/></template>
					<template v-else>{{ submitText }}</template>
					<i style="margin-left: 6px;" :class="submitIcon"></i>
				</div>
			</button>
		</div>
	</header>
	<MkNoteSimple v-if="replyTargetNote" :class="$style.targetNote" :note="replyTargetNote"/>
	<MkNoteSimple v-if="renoteTargetNote" :class="$style.targetNote" :note="renoteTargetNote"/>
	<div v-if="quoteId" :class="$style.withQuote"><i class="ti ti-quote"></i> {{ i18n.ts.quoteAttached }}<button @click="quoteId = null; renoteTargetNote = null;"><i class="ti ti-x"></i></button></div>
	<!-- JUICE: 相互のみの宛先は、投稿するときにサーバーが決める -->
	<div v-if="visibility === 'specified' && isMutualOnly" :class="[$style.toSpecified, $style.toMutualOnly]">
		<i class="ti ti-friends"></i>
		<div>{{ i18n.ts._visibility.mutualDescription }}</div>
	</div>
	<div v-else-if="visibility === 'specified'" :class="$style.toSpecified">
		<span style="margin-right: 8px;">{{ i18n.ts.recipient }}</span>
		<div :class="$style.visibleUsers">
			<span v-for="u in visibleUsers" :key="u.id" :class="$style.visibleUser">
				<MkAcct :user="u"/>
				<button class="_button" style="padding: 4px 8px;" @click="removeVisibleUser(u.id)"><i class="ti ti-x"></i></button>
			</span>
			<button class="_buttonPrimary" style="padding: 4px; border-radius: 8px;" @click="addVisibleUser"><i class="ti ti-plus ti-fw"></i></button>
		</div>
	</div>
	<MkInfo v-if="!store.r.tips.value.postForm" :class="$style.showHowToUse" closable @close="closeTip('postForm')">
		<button class="_textButton" @click="showTour">{{ i18n.ts._postForm.showHowToUse }}</button>
	</MkInfo>
	<!-- JUICE: チャンネルの投稿フォームに、チャンネルの外へ投稿する下書きを戻したとき -->
	<MkInfo v-if="props.channel != null && targetChannel == null" :class="$style.outsideChannel">{{ i18n.ts._postForm.willPostOutsideChannel }}</MkInfo>
	<MkInfo v-if="scheduledAt != null" :class="$style.scheduledAt">
		<I18n :src="i18n.ts.scheduleToPostOnX" tag="span">
			<template #x>
				<MkTime :time="scheduledAt" :mode="'detail'" style="font-weight: bold;"/>
			</template>
		</I18n> - <button class="_textButton" @click="cancelSchedule()">{{ i18n.ts.cancel }}</button>
	</MkInfo>
	<MkInfo v-if="hasNotSpecifiedMentions" warn :class="$style.hasNotSpecifiedMentions">{{ i18n.ts.notSpecifiedMentionWarning }} - <button class="_textButton" @click="addMissingMention()">{{ i18n.ts.add }}</button></MkInfo>
	<div v-show="useCw" :class="$style.cwOuter">
		<input ref="cwInputEl" v-model="cw" :class="$style.cw" :placeholder="i18n.ts.annotation" @keydown="onKeydown" @keyup="onKeyup" @compositionend="onCompositionEnd">
		<div v-if="maxCwTextLength - cwTextLength < 20" :class="['_acrylic', $style.cwTextCount, { [$style.cwTextOver]: cwTextLength > maxCwTextLength }]">{{ maxCwTextLength - cwTextLength }}</div>
	</div>
	<div :class="[$style.textOuter, { [$style.withCw]: useCw }]">
		<div v-if="targetChannel" :class="$style.colorBar" :style="{ background: targetChannel.color }"></div>
		<textarea ref="textareaEl" v-model="text" :class="[$style.text]" :disabled="posting || posted" :readonly="textAreaReadOnly" :placeholder="placeholder" data-testid="post-form-text" @keydown="onKeydown" @keyup="onKeyup" @paste="onPaste" @compositionupdate="onCompositionUpdate" @compositionend="onCompositionEnd"></textarea>
		<div v-if="maxTextLength - textLength < 100" :class="['_acrylic', $style.textCount, { [$style.textOver]: textLength > maxTextLength }]">{{ maxTextLength - textLength }}</div>
	</div>
	<input v-show="withHashtags" ref="hashtagsInputEl" v-model="hashtags" :class="$style.hashtags" :placeholder="i18n.ts.hashtags" list="hashtags">
	<XPostFormAttaches v-model="files" @detach="detachFile" @changeSensitive="updateFileSensitive" @changeAIGenerated="updateFileAIGenerated" @changeName="updateFileName"/>
	<div v-if="uploader.items.value.length > 0" style="padding: 12px;">
		<MkTip k="postFormUploader">
			{{ i18n.ts._postForm.uploaderTip }}
		</MkTip>
		<MkUploaderItems :items="uploader.items.value" @showMenu="(item, ev) => showPerUploadItemMenu(item, ev)" @showMenuViaContextmenu="(item, ev) => showPerUploadItemMenuViaContextmenu(item, ev)"/>
	</div>
	<MkPollEditor v-if="poll" v-model="poll" @destroyed="poll = null"/>
	<MkNotePreview v-if="showPreview" :class="$style.preview" :text="text" :files="files" :poll="poll ?? undefined" :useCw="useCw" :cw="cw" :user="postAccount ?? $i"/>
	<div v-if="showingOptions" style="padding: 8px 16px;">
	</div>
	<footer ref="footerEl" :class="$style.footer">
		<div :class="$style.footerLeft">
			<button v-tooltip="i18n.ts.attachFile + ' (' + i18n.ts.upload + ')'" class="_button" :class="$style.footerButton" @click="chooseFileFromPc"><i class="ti ti-photo-plus"></i></button>
			<button v-tooltip="i18n.ts.attachFile + ' (' + i18n.ts.fromDrive + ')'" class="_button" :class="$style.footerButton" @click="chooseFileFromDrive"><i class="ti ti-cloud-download"></i></button>
			<button v-tooltip="i18n.ts.poll" class="_button" :class="[$style.footerButton, { [$style.footerButtonActive]: poll }]" @click="togglePoll"><i class="ti ti-chart-arrows"></i></button>
			<button v-tooltip="i18n.ts.useCw" class="_button" :class="[$style.footerButton, { [$style.footerButtonActive]: useCw }]" @click="useCw = !useCw"><i class="ti ti-eye-off"></i></button>
			<button v-tooltip="i18n.ts.aiGenerated" class="_button" :class="[$style.footerButton, $style.footerButtonJuice, { [$style.footerButtonActive]: isAIGenerated }]" @click="isAIGenerated = !isAIGenerated"><i class="ti ti-ai" :class="$style.aiGeneratedButtonIcon"></i><img src="/client-assets/juice-glass.svg" alt="" :class="$style.footerButtonJuiceBadge"/></button>
			<button v-tooltip="i18n.ts._juice.isNovel" class="_button" :class="[$style.footerButton, $style.footerButtonJuice, { [$style.footerButtonActive]: isNovel }]" @click="isNovel = !isNovel"><i class="ti ti-book"></i><img src="/client-assets/juice-glass.svg" alt="" :class="$style.footerButtonJuiceBadge"/></button>
			<!-- JUICE: 落書き(描いた絵を添付する) -->
			<button v-tooltip="i18n.ts._juice.doodle" class="_button" :class="[$style.footerButton, $style.footerButtonJuice]" @click="chooseDoodle"><i class="ti ti-scribble"></i><img src="/client-assets/juice-glass.svg" alt="" :class="$style.footerButtonJuiceBadge"/></button>
			<button v-tooltip="i18n.ts.hashtags" class="_button" :class="[$style.footerButton, { [$style.footerButtonActive]: withHashtags }]" @click="withHashtags = !withHashtags"><i class="ti ti-hash"></i></button>
			<button v-tooltip="i18n.ts.mention" class="_button" :class="$style.footerButton" @click="insertMention"><i class="ti ti-at"></i></button>
			<button v-if="showAddMfmFunction" v-tooltip="i18n.ts.addMfmFunction" :class="['_button', $style.footerButton]" @click="insertMfmFunction"><i class="ti ti-palette"></i></button>
			<button v-if="postFormActions.length > 0" v-tooltip="i18n.ts.plugins" class="_button" :class="$style.footerButton" @click="showActions"><i class="ti ti-plug"></i></button>
		</div>
		<div :class="$style.footerRight">
			<button v-tooltip="i18n.ts.emoji" :class="['_button', $style.footerButton]" @click="insertEmoji"><i class="ti ti-mood-happy"></i></button>
		</div>
	</footer>
	<datalist id="hashtags">
		<option v-for="hashtag in recentHashtags" :key="hashtag" :value="hashtag"></option>
	</datalist>
</div>
</template>

<script lang="ts" setup>
import { watch, nextTick, onMounted, defineAsyncComponent, provide, shallowRef, ref, computed, useTemplateRef, onUnmounted, onBeforeUnmount } from 'vue';
import * as mfm from 'mfm-js';
import * as Misskey from 'misskey-js';
import insertTextAtCursor from 'insert-text-at-cursor';
import { toASCII } from 'punycode.js';
import { host, url, langs, lang as uiLang } from '@@/js/config.js';
import MkUploaderItems from './MkUploaderItems.vue';
import type { Ref, ShallowRef } from 'vue';
import type { PostFormProps } from '@/types/post-form.js';
import type { MenuItem } from '@/types/menu.js';
import type { PollEditorModelValue } from '@/components/MkPollEditor.vue';
import type { UploaderItem } from '@/composables/use-uploader.js';
import MkNotePreview from '@/components/MkNotePreview.vue';
import XPostFormAttaches from '@/components/MkPostFormAttaches.vue';
import XTextCounter from '@/components/MkPostForm.TextCounter.vue';
import MkPollEditor from '@/components/MkPollEditor.vue';
import MkNoteSimple from '@/components/MkNoteSimple.vue';
import { erase, unique } from '@/utility/array.js';
import { extractMentions } from '@/utility/extract-mentions.js';
import { formatTimeString } from '@/utility/format-time-string.js';
import { Autocomplete } from '@/utility/autocomplete.js';
import * as os from '@/os.js';
import { isNovelTextFile } from '@/utility/novel-text-file.js';
import { pickDoodleToAttach } from '@/utility/doodle.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { chooseDriveFile } from '@/utility/drive.js';
import { store } from '@/store.js';
import MkInfo from '@/components/MkInfo.vue';
import { i18n } from '@/i18n.js';
import { instance } from '@/instance.js';
import { ensureSignin, notesCount, incNotesCount } from '@/i.js';
import { getAccounts, getAccountMenu } from '@/accounts.js';
import { deepClone } from '@/utility/clone.js';
import MkRippleEffect from '@/components/MkRippleEffect.vue';
import { miLocalStorage } from '@/local-storage.js';
import { claimAchievement } from '@/utility/achievements.js';
import { emojiPicker } from '@/utility/emoji-picker.js';
import { mfmFunctionPicker } from '@/utility/mfm-function-picker.js';
import { prefer } from '@/preferences.js';
import { getPluginHandlers } from '@/plugin.js';
import { DI } from '@/di.js';
import { globalEvents } from '@/events.js';
import { checkDragDataType, getDragData } from '@/drag-and-drop.js';
import { useUploader } from '@/composables/use-uploader.js';
import { startTour } from '@/utility/tour.js';
import { closeTip } from '@/tips.js';
import { juicePublicSettingsCache } from '@/cache.js';

const $i = ensureSignin();

const props = withDefaults(defineProps<PostFormProps & {
	fixed?: boolean;
	autofocus?: boolean;
	freezeAfterPosted?: boolean;
	mock?: boolean;
}>(), {
	initialVisibleUsers: () => [],
	autofocus: true,
	mock: false,
	initialLocalOnly: undefined,
});

provide(DI.mock, props.mock);

const emit = defineEmits<{
	(ev: 'posted'): void;
	(ev: 'cancel'): void;
	(ev: 'esc'): void;

	// Mock用
	(ev: 'fileChangeSensitive', fileId: string, to: boolean): void;
}>();

const textareaEl = useTemplateRef('textareaEl');
const cwInputEl = useTemplateRef('cwInputEl');
const hashtagsInputEl = useTemplateRef('hashtagsInputEl');
const visibilityButton = useTemplateRef('visibilityButton');
const otherSettingsButton = useTemplateRef('otherSettingsButton');
const accountMenuEl = useTemplateRef('accountMenuEl');
const footerEl = useTemplateRef('footerEl');
const submitButtonEl = useTemplateRef('submitButtonEl');

const posting = ref(false);
const posted = ref(false);
const text = ref(props.initialText ?? '');
const files = ref(props.initialFiles ?? []);
const poll = ref<PollEditorModelValue | null>(null);
const useCw = ref<boolean>(!!props.initialCw);
const isAIGenerated = ref<boolean>(false);
// JUICE: メディアタイムラインからこの投稿を除外するか
const hideFromMediaTimeline = ref<boolean>(false);
// JUICE: 「小説」フラグ
const isNovel = ref<boolean>(false);
// JUICE: ドライブで「小説」フラグを付けた.txtファイルが新たに添付されたら、投稿自体にも
// 小説フラグを立てる(新しく加わったファイルだけを見るので、後から手動で外した場合は尊重する)
watch(() => files.value.map(f => f.id), (ids, oldIds) => {
	const added = files.value.filter(f => !(oldIds ?? []).includes(f.id));
	if (added.some(f => f.isNovel)) isNovel.value = true;
}, { immediate: true });

// JUICE: 設定で決めていれば、この投稿フォームで新しく添付した(アップロード・ドライブから選んだ・ドロップした)txtを、
// 初めからほかの人にダウンロードさせない。下書きから戻した・「削除して編集」のファイルは、前に決めたままにする
function applyNovelDownloadDefault(added: Misskey.entities.DriveFile[]): void {
	if (props.mock || !prefer.s.novelTextDownloadDisabledByDefault) return;
	for (const file of added) {
		if (file.novelDownloadDisabled || !isNovelTextFile(file)) continue;
		misskeyApi('drive/files/update', { fileId: file.id, novelDownloadDisabled: true }).then(() => {
			file.novelDownloadDisabled = true;
		}).catch(err => {
			os.alert({ type: 'error', title: i18n.ts.error, text: err.message });
		});
	}
}

const mediaTimelineEnabled = ref(false);
juicePublicSettingsCache.fetch().then(res => {
	mediaTimelineEnabled.value = res.mediaTimelineEnabled;
});
const showPreview = ref(store.s.showPreview);
watch(showPreview, () => store.set('showPreview', showPreview.value));
const showAddMfmFunction = ref(prefer.s.enableQuickAddMfmFunction);
watch(showAddMfmFunction, () => prefer.commit('enableQuickAddMfmFunction', showAddMfmFunction.value));
const cw = ref<string | null>(props.initialCw ?? null);
const localOnly = ref(props.initialLocalOnly ?? (prefer.s.rememberNoteVisibility ? store.s.localOnly : prefer.s.defaultNoteLocalOnly));
const visibility = ref(props.initialVisibility ?? (prefer.s.rememberNoteVisibility ? store.s.visibility : prefer.s.defaultNoteVisibility));
// JUICE: 「相互のみ」。visibilityはspecifiedのまま、宛先(相互フォローの人)は投稿するときにサーバーが決める
const isMutualOnly = ref(props.initialVisibility == null && prefer.s.rememberNoteVisibility && visibility.value === 'specified' && store.s.isMutualOnly);
const visibleUsers = ref<Misskey.entities.UserLite[]>([]);
if (props.initialVisibleUsers) {
	props.initialVisibleUsers.forEach(u => pushVisibleUser(u));
}
const reactionAcceptance = ref(store.s.reactionAcceptance);

// JUICE: 投稿の言語は、アカウントの言語設定(無ければ表示言語)から始める。
// アカウントの言語はlangmapのコード(ja・frなど)なので、選べる言語(UIの言語、ja-JPなど)に合わせる
// (同じコードが無ければ主な言語が同じもの、それも無ければ表示言語)
function initialPostLang(): string {
	const account = $i.lang;
	if (account == null) return uiLang;
	if (langs.some(([k]) => k === account)) return account;
	const primary = account.split('-')[0].toLowerCase();
	return langs.find(([k]) => k.split('-')[0].toLowerCase() === primary)?.[0] ?? uiLang;
}

const lang = ref<string | null>(initialPostLang());
const scheduledAt = ref<number | null>(null);
const draghover = ref(false);
const quoteId = ref<string | null>(null);
const hasNotSpecifiedMentions = ref(false);
const recentHashtags = ref(JSON.parse(miLocalStorage.getItem('hashtags') ?? '[]'));
const imeText = ref('');
const showingOptions = ref(false);
const textAreaReadOnly = ref(false);
const justEndedComposition = ref(false);
const renoteTargetNote: ShallowRef<PostFormProps['renote'] | null> = shallowRef(props.renote);
const replyTargetNote: ShallowRef<PostFormProps['reply'] | null> = shallowRef(props.reply);
const targetChannel = shallowRef(props.channel);
// JUICE: 連合用のハッシュタグを設定したチャンネルなら、チャンネルの投稿も連合できる(公開で投稿できない人は除く。サーバー側も同じ)
const channelCanFederate = computed(() => targetChannel.value?.federationTag != null && !$i.isSilenced);

const serverDraftId = ref<string | null>(null);
const postFormActions = getPluginHandlers('post_form_action');

let textAutocomplete: Autocomplete | null = null;
let cwAutocomplete: Autocomplete | null = null;
let hashtagAutocomplete: Autocomplete | null = null;

const uploader = useUploader({
	multiple: true,
});

onUnmounted(() => {
	uploader.dispose();
});

uploader.events.on('itemUploaded', ctx => {
	files.value.push(ctx.item.uploaded!);
	applyNovelDownloadDefault([ctx.item.uploaded!]);
	uploader.removeItem(ctx.item);
});

const draftKey = computed((): string => {
	// JUICE: 削除して編集の内容も、通常の新規投稿・返信・引用と同じ下書きキーを使う。
	// これにより、閉じた後に同じコンテキスト(新規投稿ならノートボタン、返信・引用なら
	// 同じ相手への返信・引用)で改めて投稿フォームを開くと、自動的に内容が復元される
	let key = targetChannel.value ? `channel:${targetChannel.value.id}` : '';

	if (renoteTargetNote.value) {
		key += `renote:${renoteTargetNote.value.id}`;
	} else if (replyTargetNote.value) {
		key += `reply:${replyTargetNote.value.id}`;
	} else {
		key += `note:${$i.id}`;
	}

	return key;
});

const placeholder = computed((): string => {
	if (renoteTargetNote.value) {
		return i18n.ts._postForm.quotePlaceholder;
	} else if (replyTargetNote.value) {
		return i18n.ts._postForm.replyPlaceholder;
	} else if (targetChannel.value) {
		return i18n.ts._postForm.channelPlaceholder;
	} else {
		const xs = [
			i18n.ts._postForm._placeholders.a,
			i18n.ts._postForm._placeholders.b,
			i18n.ts._postForm._placeholders.c,
			i18n.ts._postForm._placeholders.d,
			i18n.ts._postForm._placeholders.e,
			i18n.ts._postForm._placeholders.f,
		];
		return xs[Math.floor(Math.random() * xs.length)];
	}
});

const submitText = computed((): string => {
	return scheduledAt.value != null
		? i18n.ts.schedule
		: renoteTargetNote.value
			? i18n.ts.quote
			: replyTargetNote.value
				? i18n.ts.reply
				: i18n.ts.note;
});

const submitIcon = computed((): string => {
	return posted.value ? 'ti ti-check' : scheduledAt.value != null ? 'ti ti-calendar-time' : replyTargetNote.value ? 'ti ti-arrow-back-up' : renoteTargetNote.value ? 'ti ti-quote' : 'ti ti-send';
});

const textLength = computed((): number => {
	return (text.value + imeText.value).length;
});

const maxTextLength = computed((): number => {
	return instance ? instance.maxNoteTextLength : 1000;
});

const cwTextLength = computed((): number => {
	return cw.value?.length ?? 0;
});

const maxCwTextLength = 100;

const canPost = computed((): boolean => {
	return !props.mock && !posting.value && !posted.value && !uploader.uploading.value && (uploader.items.value.length === 0 || uploader.readyForUpload.value) &&
		(
			1 <= textLength.value ||
			1 <= files.value.length ||
			1 <= uploader.items.value.length ||
			poll.value != null ||
			renoteTargetNote.value != null ||
			quoteId.value != null
		) &&
		(textLength.value <= maxTextLength.value) &&
		(
			useCw.value ?
				(
					cw.value != null && cw.value.trim() !== '' &&
					cwTextLength.value <= maxCwTextLength
				) : true
		) &&
		(files.value.length <= 16) &&
		(!poll.value || poll.value.choices.length >= 2);
});

// cannot save pure renote as draft
const canSaveAsServerDraft = computed((): boolean => {
	return canPost.value && (textLength.value > 0 || files.value.length > 0 || poll.value != null);
});

const withHashtags = store.model('postFormWithHashtags');
const hashtags = store.model('postFormHashtags');

watch(text, () => {
	checkMissingMention();
}, { immediate: true });

watch(visibility, () => {
	checkMissingMention();
}, { immediate: true });

// JUICE: 「指名」と「相互のみ」はどちらもvisibilityがspecifiedなので、切り替えただけでは上のwatchが動かない
watch(isMutualOnly, () => {
	checkMissingMention();
});

watch(visibleUsers, () => {
	checkMissingMention();
}, {
	deep: true,
});

if (props.mention) {
	text.value = props.mention.host ? `@${props.mention.username}@${toASCII(props.mention.host)}` : `@${props.mention.username}`;
	text.value += ' ';
}

if (replyTargetNote.value && (replyTargetNote.value.user.username !== $i.username || (replyTargetNote.value.user.host != null && replyTargetNote.value.user.host !== host))) {
	text.value = `@${replyTargetNote.value.user.username}${replyTargetNote.value.user.host != null ? '@' + toASCII(replyTargetNote.value.user.host) : ''} `;
}

if (replyTargetNote.value && replyTargetNote.value.text != null) {
	const ast = mfm.parse(replyTargetNote.value.text);
	const otherHost = replyTargetNote.value.user.host;

	for (const x of extractMentions(ast)) {
		const mention = x.host ?
			`@${x.username}@${toASCII(x.host)}` :
			(otherHost == null || otherHost === host) ?
				`@${x.username}` :
				`@${x.username}@${toASCII(otherHost)}`;

		// 自分は除外
		if ($i.username === x.username && (x.host == null || x.host === host)) continue;

		// 重複は除外
		if (text.value.includes(`${mention} `)) continue;

		text.value += `${mention} `;
	}
}

if ($i.isSilenced && visibility.value === 'public') {
	visibility.value = 'home';
}

if (targetChannel.value) {
	visibility.value = 'public';
	isMutualOnly.value = false;
	// JUICE: 連合するチャンネルでは、連合なしにするかはいつもの投稿と同じ設定から始める(投稿ごとに切り替えられる)
	if (!channelCanFederate.value) localOnly.value = true;
}

// 公開以外へのリプライ時は元の公開範囲を引き継ぐ
if (replyTargetNote.value && ['home', 'followers', 'specified'].includes(replyTargetNote.value.visibility)) {
	if (replyTargetNote.value.visibility === 'home' && visibility.value === 'followers') {
		visibility.value = 'followers';
	} else if (['home', 'followers'].includes(replyTargetNote.value.visibility) && visibility.value === 'specified') {
		visibility.value = 'specified';
	} else {
		visibility.value = replyTargetNote.value.visibility;
	}
	// JUICE: 公開以外のノートへの返信は、返信先の公開範囲に合わせる(覚えていた「相互のみ」は使わず、返信先の人だけに返信する。
	// 公開のノートへの返信は、ふつうの投稿と同じく、覚えていた公開範囲から始まる)。
	// 自分のノートに続きを書くときは、指名にすると宛先が空になって、自分にしか見えないノートになってしまうので、
	// 「相互のみ」のノートの続きは「相互のみ」にして、ホーム・フォロワーのノートの続きには、覚えていた「相互のみ」を使う
	isMutualOnly.value = visibility.value === 'specified' && replyTargetNote.value.userId === $i.id &&
		(replyTargetNote.value.visibility === 'specified' ? replyTargetNote.value.isMutualOnly === true : isMutualOnly.value);

	if (visibility.value === 'specified') {
		// JUICE: 相互のみのノートの宛先(投稿した人の相互フォローの人)は引き継がず、投稿した人だけに返信する
		if (replyTargetNote.value.visibleUserIds && !replyTargetNote.value.isMutualOnly) {
			misskeyApi('users/show', {
				userIds: replyTargetNote.value.visibleUserIds.filter(uid => uid !== $i.id && uid !== replyTargetNote.value?.userId),
			}).then(users => {
				users.forEach(u => pushVisibleUser(u));
			});
		}

		if (replyTargetNote.value.userId !== $i.id) {
			pushVisibleUser(replyTargetNote.value.user);
		}
	}
}

if (props.specified) {
	visibility.value = 'specified';
	isMutualOnly.value = false;
	pushVisibleUser(props.specified);
}

// keep cw when reply
if (prefer.s.keepCw && replyTargetNote.value && replyTargetNote.value.cw) {
	useCw.value = true;
	cw.value = replyTargetNote.value.cw;
}

function watchForDraft() {
	watch(text, () => saveDraft());
	watch(useCw, () => saveDraft());
	watch(cw, () => saveDraft());
	watch(poll, () => saveDraft());
	watch(files, () => saveDraft(), { deep: true });
	watch(visibility, () => saveDraft());
	watch(isMutualOnly, () => saveDraft());
	watch(localOnly, () => saveDraft());
	watch(isAIGenerated, () => saveDraft());
	watch(hideFromMediaTimeline, () => saveDraft());
	watch(isNovel, () => saveDraft());
	watch(quoteId, () => saveDraft());
	watch(reactionAcceptance, () => saveDraft());
	watch(scheduledAt, () => saveDraft());
}

function checkMissingMention() {
	// JUICE: 相互のみは宛先を選ばないので、宛先に入っていないメンションを知らせない
	if (visibility.value === 'specified' && !isMutualOnly.value) {
		const ast = mfm.parse(text.value);

		for (const x of extractMentions(ast)) {
			if (!visibleUsers.value.some(u => (u.username === x.username) && ((u.host === x.host) || (x.host === host && u.host == null)))) {
				hasNotSpecifiedMentions.value = true;
				return;
			}
		}
	}
	hasNotSpecifiedMentions.value = false;
}

function addMissingMention() {
	const ast = mfm.parse(text.value);

	for (const x of extractMentions(ast)) {
		if (!visibleUsers.value.some(u => (u.username === x.username) && (u.host === x.host))) {
			misskeyApi('users/show', { username: x.username, host: x.host }).then(user => {
				pushVisibleUser(user);
			});
		}
	}
}

function togglePoll() {
	if (poll.value) {
		poll.value = null;
	} else {
		poll.value = {
			choices: ['', ''],
			multiple: false,
			expiresAt: null,
			expiredAfter: null,
		};
	}
}

function addTag(tag: string) {
	if (textareaEl.value == null) return;
	insertTextAtCursor(textareaEl.value, ` #${tag} `);
}

function focus() {
	if (textareaEl.value) {
		textareaEl.value.focus();
		textareaEl.value.setSelectionRange(textareaEl.value.value.length, textareaEl.value.value.length);
	}
}

function chooseFileFromPc(ev: PointerEvent) {
	if (props.mock) return;

	os.chooseFileFromPc({ multiple: true }).then(files => {
		if (files.length === 0) return;
		uploader.addFiles(files);
	});
}

function chooseFileFromDrive(ev: PointerEvent) {
	if (props.mock) return;

	chooseDriveFile({ multiple: true }).then(driveFiles => {
		files.value.push(...driveFiles);
		applyNovelDownloadDefault(driveFiles);
	});
}

// JUICE: 落書きを描いて(続きを描いて)、その絵を添付する
function chooseDoodle(ev: PointerEvent) {
	if (props.mock) return;
	pickDoodleToAttach((ev.currentTarget ?? ev.target) as HTMLElement, (file) => {
		files.value.push(file);
	});
}

function detachFile(id: Misskey.entities.DriveFile['id']) {
	files.value = files.value.filter(x => x.id !== id);
}

function updateFileSensitive(file: Misskey.entities.DriveFile, isSensitive: boolean) {
	if (props.mock) {
		emit('fileChangeSensitive', file.id, isSensitive);
	}
	files.value[files.value.findIndex(x => x.id === file.id)].isSensitive = isSensitive;
}

function updateFileAIGenerated(file: Misskey.entities.DriveFile, isAIGenerated: boolean) {
	files.value[files.value.findIndex(x => x.id === file.id)].isAIGenerated = isAIGenerated;
}

function updateFileName(file: Misskey.entities.DriveFile, name: Misskey.entities.DriveFile['name']) {
	files.value[files.value.findIndex(x => x.id === file.id)].name = name;
}

function setVisibility() {
	if (targetChannel.value) {
		visibility.value = 'public';
		// JUICE: 連合するチャンネルでは、連合なしにしたかどうかはそのままにする
		if (!channelCanFederate.value) localOnly.value = true;
		return;
	}

	const { dispose } = os.popup(defineAsyncComponent(() => import('@/components/MkVisibilityPicker.vue')), {
		currentVisibility: visibility.value,
		isSilenced: $i.isSilenced,
		anchorElement: visibilityButton.value,
		...(replyTargetNote.value ? { isReplyVisibilitySpecified: replyTargetNote.value.visibility === 'specified' } : {}),
		// JUICE: 相互のみ
		currentIsMutualOnly: visibility.value === 'specified' && isMutualOnly.value,
		isReplyMutualOnly: replyTargetNote.value?.visibility === 'specified' && replyTargetNote.value.isMutualOnly === true,
	}, {
		changeVisibility: (v, mutualOnly) => { // JUICE: 相互のみ (mutualOnly)
			visibility.value = v;
			isMutualOnly.value = v === 'specified' && mutualOnly;
			if (prefer.s.rememberNoteVisibility) {
				store.set('visibility', visibility.value);
				store.set('isMutualOnly', isMutualOnly.value);
				keepAfterServerDraft({ visibility: visibility.value, isMutualOnly: isMutualOnly.value }); // JUICE
			}
		},
		closed: () => dispose(),
	});
}

async function toggleLocalOnly() {
	if (targetChannel.value) {
		visibility.value = 'public';
		// JUICE: 連合用のハッシュタグを設定したチャンネルでは、連合なしを切り替えられる
		if (channelCanFederate.value) {
			localOnly.value = !localOnly.value;
		} else {
			localOnly.value = true;
		}
		return;
	}

	const neverShowInfo = miLocalStorage.getItem('neverShowLocalOnlyInfo');

	if (!localOnly.value && neverShowInfo !== 'true') {
		const confirm = await os.actions({
			type: 'question',
			title: i18n.ts.disableFederationConfirm,
			text: i18n.ts.disableFederationConfirmWarn,
			actions: [
				{
					value: 'yes' as const,
					text: i18n.ts.disableFederationOk,
					primary: true,
				},
				{
					value: 'neverShow' as const,
					text: `${i18n.ts.disableFederationOk} (${i18n.ts.neverShow})`,
					danger: true,
				},
				{
					value: 'no' as const,
					text: i18n.ts.cancel,
				},
			],
		});
		if (confirm.canceled) return;
		if (confirm.result === 'no') return;

		if (confirm.result === 'neverShow') {
			miLocalStorage.setItem('neverShowLocalOnlyInfo', 'true');
		}
	}

	localOnly.value = !localOnly.value;
	if (prefer.s.rememberNoteVisibility) {
		store.set('localOnly', localOnly.value);
		keepAfterServerDraft({ localOnly: localOnly.value }); // JUICE
	}
}

async function toggleReactionAcceptance() {
	const select = await os.select({
		title: i18n.ts.reactionAcceptance,
		items: [
			{ value: null, label: i18n.ts.all },
			{ value: 'likeOnlyForRemote' as const, label: i18n.ts.likeOnlyForRemote },
			{ value: 'nonSensitiveOnly' as const, label: i18n.ts.nonSensitiveOnly },
			{ value: 'nonSensitiveOnlyForLocalLikeOnlyForRemote' as const, label: i18n.ts.nonSensitiveOnlyForLocalLikeOnlyForRemote },
			{ value: 'likeOnly' as const, label: i18n.ts.likeOnly },
		],
		default: reactionAcceptance.value,
	});
	if (select.canceled) return;
	reactionAcceptance.value = select.result;
}

// JUICE
async function toggleLang() {
	const select = await os.select({
		title: i18n.ts._postLanguage.title,
		items: [
			{ value: null, label: i18n.ts._postLanguage.auto },
			...langs.map(([k, v]) => ({ value: k as string | null, label: v })),
		],
		default: lang.value,
	});
	if (select.canceled) return;
	lang.value = select.result;
}

//#region その他の設定メニューpopup
function showOtherSettings() {
	let reactionAcceptanceIcon = 'ti ti-icons';
	let reactionAcceptanceCaption = '';

	switch (reactionAcceptance.value) {
		case 'likeOnly':
			reactionAcceptanceIcon = 'ti ti-heart _love';
			reactionAcceptanceCaption = i18n.ts.likeOnly;
			break;

		case 'likeOnlyForRemote':
			reactionAcceptanceIcon = 'ti ti-heart-plus';
			reactionAcceptanceCaption = i18n.ts.likeOnlyForRemote;
			break;

		case 'nonSensitiveOnly':
			reactionAcceptanceCaption = i18n.ts.nonSensitiveOnly;
			break;

		case 'nonSensitiveOnlyForLocalLikeOnlyForRemote':
			reactionAcceptanceCaption = i18n.ts.nonSensitiveOnlyForLocalLikeOnlyForRemote;
			break;

		default:
			reactionAcceptanceCaption = i18n.ts.all;
			break;
	}

	const menuItems = [{
		type: 'component',
		component: XTextCounter,
		props: {
			textLength: textLength,
		},
	}, { type: 'divider' }, {
		icon: reactionAcceptanceIcon,
		text: i18n.ts.reactionAcceptance,
		caption: reactionAcceptanceCaption,
		action: () => {
			toggleReactionAcceptance();
		},
	}, {
		// JUICE
		icon: 'ti ti-language',
		text: i18n.ts._postLanguage.title,
		caption: lang.value ? (langs.find(([k]) => k === lang.value)?.[1] ?? lang.value) : i18n.ts._postLanguage.auto,
		badge: true,
		action: () => {
			toggleLang();
		},
	}, ...(mediaTimelineEnabled.value ? [{
		// JUICE: メディアタイムラインが有効なインスタンスでのみ表示する
		type: 'switch' as const,
		icon: 'ti ti-photo-off',
		text: i18n.ts._juice.hideFromMediaTimeline,
		badge: true,
		ref: hideFromMediaTimeline,
	}] : []), { type: 'divider' }, {
		type: 'button',
		text: i18n.ts._drafts.saveToDraft,
		icon: 'ti ti-cloud-upload',
		action: async () => {
			if (!canSaveAsServerDraft.value) {
				return os.alert({
					type: 'error',
					text: i18n.ts._drafts.cannotCreateDraft,
				});
			}
			saveServerDraft();
		},
	}, ...($i.policies.scheduledNoteLimit > 0 ? [{
		icon: 'ti ti-calendar-time',
		text: i18n.ts.schedulePost + '...',
		action: () => {
			schedule();
		},
	}] : []), { type: 'divider' }, {
		type: 'switch',
		icon: 'ti ti-eye',
		text: i18n.ts.preview,
		ref: showPreview,
	}, {
		icon: 'ti ti-trash',
		text: i18n.ts.reset,
		danger: true,
		action: async () => {
			if (props.mock) return;
			const before = stateBeforeServerDraft; // JUICE
			const { canceled } = await os.confirm({
				type: 'question',
				text: i18n.ts.resetAreYouSure,
			});
			if (canceled) return;
			// JUICE: 確認している間に下書きの投稿が終わって、書きかけだったものに戻っていたら、それは消さない
			if (stateBeforeServerDraft !== before) return;
			beforeReplacing(); // JUICE
			clear({ resetHashtags: true });
			leaveServerDraft(restoredServerDraft); // JUICE
		},
	}] satisfies MenuItem[];

	os.popupMenu(menuItems, otherSettingsButton.value);
}
//#endregion

function pushVisibleUser(user: Misskey.entities.UserLite) {
	if (!visibleUsers.value.some(u => u.username === user.username && u.host === user.host)) {
		visibleUsers.value.push(user);
	}
}

function addVisibleUser() {
	os.selectUser().then(user => {
		pushVisibleUser(user);

		if (!text.value.toLowerCase().includes(`@${user.username.toLowerCase()}`)) {
			text.value = `@${Misskey.acct.toString(user)} ${text.value}`;
		}
	});
}

function removeVisibleUser(id: string) {
	visibleUsers.value = visibleUsers.value.filter(u => u.id !== id);
}

// JUICE: 投稿先のチャンネルを決める。チャンネルへの投稿は、いつも公開になる(「相互のみ」や指名にはならない)ので、
// 見せる公開範囲も、実際に投稿されるものに合わせる
function setTargetChannel(channel: PostFormProps['channel']) {
	targetChannel.value = channel;
	if (channel == null) return;
	visibility.value = 'public';
	isMutualOnly.value = false;
	if (!channelCanFederate.value) localOnly.value = true;
}

function clear(options: { resetHashtags?: boolean } = {}) {
	text.value = '';
	cw.value = null;
	files.value = [];
	poll.value = null;
	quoteId.value = null;
	scheduledAt.value = null;
	if (options.resetHashtags) {
		hashtags.value = '';
		withHashtags.value = false;
	}
	uploader.reset();
}

function onKeydown(ev: KeyboardEvent) {
	if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey) && canPost.value) post();

	// justEndedComposition.value is for Safari, which keyDown occurs after compositionend.
	// ev.isComposing is for another browsers.
	if (ev.key === 'Escape' && !justEndedComposition.value && !ev.isComposing) emit('esc');
}

function onKeyup(ev: KeyboardEvent) {
	justEndedComposition.value = false;
}

function onCompositionUpdate(ev: CompositionEvent) {
	imeText.value = ev.data;
}

function onCompositionEnd(ev: CompositionEvent) {
	imeText.value = '';
	justEndedComposition.value = true;
}

const pastedFileName = 'yyyy-MM-dd HH-mm-ss [{{number}}]';

async function onPaste(ev: ClipboardEvent) {
	if (props.mock) return;
	if (ev.clipboardData == null) return;
	if (textareaEl.value == null) return;

	let pastedFiles: File[] = [];
	for (const { item, i } of Array.from(ev.clipboardData.items, (data, x) => ({ item: data, i: x }))) {
		if (item.kind === 'file') {
			const file = item.getAsFile();
			if (!file) continue;
			const lio = file.name.lastIndexOf('.');
			const ext = lio >= 0 ? file.name.slice(lio) : '';
			const formattedName = `${formatTimeString(new Date(file.lastModified), pastedFileName).replace(/{{number}}/g, `${i + 1}`)}${ext}`;
			const renamedFile = new File([file], formattedName, { type: file.type });
			pastedFiles.push(renamedFile);
		}
	}
	if (pastedFiles.length > 0) {
		ev.preventDefault();
		uploader.addFiles(pastedFiles);
		return;
	}

	const paste = ev.clipboardData.getData('text');

	if (!renoteTargetNote.value && !quoteId.value && paste.startsWith(url + '/notes/')) {
		ev.preventDefault();

		const { canceled } = await os.confirm({
			type: 'info',
			text: i18n.ts.quoteQuestion,
		});

		if (canceled) {
			insertTextAtCursor(textareaEl.value, paste);
			return;
		}

		quoteId.value = paste.substring(url.length).match(/^\/notes\/(.+?)\/?$/)?.[1] ?? null;
	}

	if (paste.length > 1000) {
		ev.preventDefault();

		const { canceled } = await os.confirm({
			type: 'info',
			text: i18n.ts.attachAsFileQuestion,
		});

		if (canceled) {
			insertTextAtCursor(textareaEl.value, paste);
			return;
		}

		const fileName = formatTimeString(new Date(), pastedFileName).replace(/{{number}}/g, '0');
		const file = new File([paste], `${fileName}.txt`, { type: 'text/plain' });
		uploader.addFiles([file]);
	}
}

function onDragover(ev: DragEvent) {
	if (ev.dataTransfer == null) return;
	if (ev.dataTransfer.items[0] == null) return;

	const isFile = ev.dataTransfer.items[0].kind === 'file';
	if (isFile || checkDragDataType(ev, ['driveFiles'])) {
		ev.preventDefault();
		draghover.value = true;
		switch (ev.dataTransfer.effectAllowed) {
			case 'all':
			case 'uninitialized':
			case 'copy':
			case 'copyLink':
			case 'copyMove':
				ev.dataTransfer.dropEffect = 'copy';
				break;
			case 'linkMove':
			case 'move':
				ev.dataTransfer.dropEffect = 'move';
				break;
			default:
				ev.dataTransfer.dropEffect = 'none';
				break;
		}
	}
}

function onDragenter() {
	draghover.value = true;
}

function onDragleave() {
	draghover.value = false;
}

function onDrop(ev: DragEvent): void {
	draghover.value = false;

	// ファイルだったら
	if (ev.dataTransfer && ev.dataTransfer.files.length > 0) {
		ev.preventDefault();
		uploader.addFiles(Array.from(ev.dataTransfer.files));
		return;
	}

	//#region ドライブのファイル
	{
		const droppedData = getDragData(ev, 'driveFiles');
		if (droppedData != null) {
			files.value.push(...droppedData);
			applyNovelDownloadDefault(droppedData);
			ev.preventDefault();
		}
	}
	//#endregion
}

type StoredDrafts = {
	[key: string]: {
		updatedAt: string;
		data: {
			text: string;
			useCw: boolean;
			cw: string | null;
			visibility: 'public' | 'home' | 'followers' | 'specified';
			isMutualOnly?: boolean;
			localOnly: boolean;
			isAIGenerated: boolean;
			hideFromMediaTimeline: boolean;
			isNovel: boolean;
			files: Misskey.entities.DriveFile[];
			poll: PollEditorModelValue | null;
			visibleUserIds?: string[];
			quoteId: string | null;
			reactionAcceptance: 'likeOnly' | 'likeOnlyForRemote' | 'nonSensitiveOnly' | 'nonSensitiveOnlyForLocalLikeOnlyForRemote' | null;
			scheduledAt: number | null;
		};
	};
};

function saveDraft() {
	if (props.instant || props.mock) return;

	const draftsData = JSON.parse(miLocalStorage.getItem('drafts') ?? '{}') as StoredDrafts;

	rememberStoredDraft(draftsData); // JUICE

	draftsData[draftKey.value] = {
		updatedAt: new Date().toISOString(),
		data: {
			text: text.value,
			useCw: useCw.value,
			cw: cw.value,
			visibility: visibility.value,
			isMutualOnly: visibility.value === 'specified' && isMutualOnly.value,
			localOnly: localOnly.value,
			isAIGenerated: isAIGenerated.value,
			hideFromMediaTimeline: hideFromMediaTimeline.value,
			isNovel: isNovel.value,
			files: files.value,
			poll: poll.value,
			...( visibleUsers.value.length > 0 ? { visibleUserIds: visibleUsers.value.map(x => x.id) } : {}),
			quoteId: quoteId.value,
			reactionAcceptance: reactionAcceptance.value,
			scheduledAt: scheduledAt.value,
		},
	};

	miLocalStorage.setItem('drafts', JSON.stringify(draftsData));
}

function deleteDraft() {
	if (props.instant) return; // JUICE: 下書きに保存しない投稿フォームなので、ほかの書きかけを消さない

	const draftsData = JSON.parse(miLocalStorage.getItem('drafts') ?? '{}') as StoredDrafts;

	rememberStoredDraft(draftsData); // JUICE

	delete draftsData[draftKey.value];

	miLocalStorage.setItem('drafts', JSON.stringify(draftsData));
}

async function saveServerDraft(options: {
	isActuallyScheduled?: boolean;
} = {}) {
	return await os.apiWithDialog(serverDraftId.value == null ? 'notes/drafts/create' : 'notes/drafts/update', {
		...(serverDraftId.value == null ? {} : { draftId: serverDraftId.value }),
		text: text.value,
		cw: useCw.value ? cw.value || null : null,
		visibility: visibility.value,
		isMutualOnly: visibility.value === 'specified' && isMutualOnly.value,
		// JUICE: 指名・相互のみでは「連合なし」を選べない(ボタンを出していない)ので、すぐ投稿するときと同じく、連合ありで保存する
		// (前に選んだ「連合なし」が残っていると、予約投稿だけ、ほかのサーバーの宛先に届かなくなる)
		localOnly: visibility.value === 'specified' ? false : localOnly.value,
		isAIGenerated: isAIGenerated.value,
		hideFromMediaTimeline: hideFromMediaTimeline.value,
		isNovel: isNovel.value,
		hashtag: hashtags.value,
		fileIds: files.value.map(f => f.id),
		poll: poll.value,
		visibleUserIds: visibility.value === 'specified' && isMutualOnly.value ? [] : visibleUsers.value.map(x => x.id),
		renoteId: renoteTargetNote.value ? renoteTargetNote.value.id : quoteId.value ? quoteId.value : null,
		replyId: replyTargetNote.value ? replyTargetNote.value.id : null,
		channelId: targetChannel.value ? targetChannel.value.id : null,
		reactionAcceptance: reactionAcceptance.value,
		scheduledAt: scheduledAt.value,
		isActuallyScheduled: options.isActuallyScheduled ?? false,
	});
}

function isAnnoying(text: string): boolean {
	return text.includes('$[x2') ||
		text.includes('$[x3') ||
		text.includes('$[x4') ||
		text.includes('$[scale') ||
		text.includes('$[position');
}

async function uploadFiles() {
	await uploader.upload();

	for (const uploadedItem of uploader.items.value.filter(x => x.uploaded != null)) {
		files.value.push(uploadedItem.uploaded!);
		applyNovelDownloadDefault([uploadedItem.uploaded!]);
		uploader.removeItem(uploadedItem);
	}
}

async function post(ev?: PointerEvent) {
	if (ev != null) {
		const el = (ev.currentTarget ?? ev.target) as HTMLElement | null;

		if (el && prefer.s.animation) {
			const rect = el.getBoundingClientRect();
			const x = rect.left + (el.offsetWidth / 2);
			const y = rect.top + (el.offsetHeight / 2);
			const { dispose } = os.popup(MkRippleEffect, { x, y }, {
				end: () => dispose(),
			});
		}
	}

	// JUICE: 途中でリセットしたり、別の下書きを戻したりして、投稿フォームの中身が入れ替わることがある
	const postedDraft = restoredServerDraft;
	const replacedCountAtStart = replacedCount;
	const isReplaced = () => replacedCount !== replacedCountAtStart;

	if (scheduledAt.value != null) {
		if (uploader.items.value.some(x => x.uploaded == null)) {
			await uploadFiles();

			// アップロード失敗したものがあったら中止
			if (uploader.items.value.some(x => x.uploaded == null)) {
				return;
			}
			if (isReplaced()) return; // JUICE
		}

		await postAsScheduled();
		clear();
		leaveServerDraft(postedDraft, props.freezeAfterPosted); // JUICE
		emit('posted');
		return;
	}

	if (props.mock) return;

	if (visibility.value === 'public' && (
		(useCw.value && cw.value != null && cw.value.trim() !== '' && isAnnoying(cw.value)) || // CWが迷惑になる場合
		((!useCw.value || cw.value == null || cw.value.trim() === '') && text.value != null && text.value.trim() !== '' && isAnnoying(text.value)) // CWが無い かつ 本文が迷惑になる場合
	)) {
		const { canceled, result } = await os.actions({
			type: 'warning',
			text: i18n.ts.thisPostMayBeAnnoying,
			actions: [{
				value: 'home',
				text: i18n.ts.thisPostMayBeAnnoyingHome,
				primary: true,
			}, {
				value: 'cancel',
				text: i18n.ts.thisPostMayBeAnnoyingCancel,
			}, {
				value: 'ignore',
				text: i18n.ts.thisPostMayBeAnnoyingIgnore,
			}],
		});

		if (canceled) return;
		if (result === 'cancel') return;
		if (result === 'home') {
			visibility.value = 'home';
		}
	}

	if (uploader.items.value.some(x => x.uploaded == null)) {
		await uploadFiles();

		// アップロード失敗したものがあったら中止
		if (uploader.items.value.some(x => x.uploaded == null)) {
			return;
		}
		// JUICE: 入れ替わったあとのもの(書きかけだったものや、別の下書き)を投稿してしまわないように、中止する
		if (isReplaced()) return;
	}

	let postData = {
		text: text.value === '' ? null : text.value,
		fileIds: files.value.length > 0 ? files.value.map(f => f.id) : undefined,
		replyId: replyTargetNote.value ? replyTargetNote.value.id : undefined,
		renoteId: renoteTargetNote.value ? renoteTargetNote.value.id : quoteId.value ? quoteId.value : undefined,
		channelId: targetChannel.value ? targetChannel.value.id : undefined,
		poll: poll.value,
		cw: useCw.value ? cw.value ?? '' : null,
		localOnly: visibility.value === 'specified' ? false : localOnly.value,
		isAIGenerated: isAIGenerated.value,
		hideFromMediaTimeline: hideFromMediaTimeline.value,
		isNovel: isNovel.value,
		visibility: visibility.value,
		visibleUserIds: visibility.value === 'specified' && !isMutualOnly.value ? visibleUsers.value.map(u => u.id) : undefined,
		// JUICE: 相互のみ
		isMutualOnly: visibility.value === 'specified' && isMutualOnly.value,
		reactionAcceptance: reactionAcceptance.value,
		// JUICE: 「自動」は表示言語で投稿する(言語の無い投稿にしない)
		lang: lang.value ?? uiLang,
	};

	if (withHashtags.value && hashtags.value && hashtags.value.trim() !== '') {
		const hashtags_ = hashtags.value.trim().split(' ').map(x => x.startsWith('#') ? x : '#' + x).join(' ');
		if (!postData.text) {
			postData.text = hashtags_;
		} else {
			const postTextLines = postData.text.split('\n');
			if (postTextLines[postTextLines.length - 1].trim() === '') {
				postTextLines[postTextLines.length - 1] += hashtags_;
			} else {
				postTextLines[postTextLines.length - 1] += ' ' + hashtags_;
			}
			postData.text = postTextLines.join('\n');
		}
	}

	// plugin
	const notePostInterruptors = getPluginHandlers('note_post_interruptor');
	if (notePostInterruptors.length > 0) {
		for (const interruptor of notePostInterruptors) {
			try {
				postData = await interruptor.handler(deepClone(postData)) as typeof postData;
			} catch (err) {
				console.error(err);
			}
		}
	}

	let token: string | undefined = undefined;

	if (postAccount.value) {
		const storedAccounts = await getAccounts();
		const storedAccount = storedAccounts.find(x => x.id === postAccount.value?.id);
		if (storedAccount && storedAccount.token != null) {
			token = storedAccount.token;
		} else {
			await os.alert({
				type: 'error',
				text: 'cannot find the token of the selected account.',
			});
			return;
		}
	}

	if (isAIGenerated.value) {
		const targetFiles = files.value.filter(f => !f.isAIGenerated);
		if (targetFiles.length > 0) {
			const results = await Promise.allSettled(targetFiles.map(f =>
				misskeyApi('drive/files/update', { fileId: f.id, isAIGenerated: true }, token).then(() => {
					f.isAIGenerated = true;
					return f;
				}),
			));

			const failed = results.some(r => r.status === 'rejected');
			if (failed) {
				// JUICE: 一部だけ成功した状態のまま投稿を中断すると、
				// 投稿しなかったのにファイルだけAI生成物になって残ってしまうため、
				// 成功した分はベストエフォートで元に戻してから中断する
				const succeeded = results.filter(r => r.status === 'fulfilled').map(r => r.value);
				await Promise.allSettled(succeeded.map(f =>
					misskeyApi('drive/files/update', { fileId: f.id, isAIGenerated: false }, token).then(() => {
						f.isAIGenerated = false;
					}),
				));

				const firstError = results.find(r => r.status === 'rejected') as PromiseRejectedResult;
				await os.alert({
					type: 'error',
					text: firstError.reason?.message + '\n' + firstError.reason?.id,
				});
				return;
			}
		}
	}

	// JUICE: アップロードのあとにも待つことがある(ファイルをAI生成物にするときなど)ので、送る直前にも確かめる
	if (isReplaced()) return;

	posting.value = true;
	sentCount = replacedCount; // JUICE
	misskeyApi('notes/create', postData, token).then((res) => {
		if (props.freezeAfterPosted) {
			posted.value = true;
		} else if (!isReplaced()) { // JUICE: 投稿している間に入れ替わったものは、まだ投稿していないので消さない
			clear();
		}

		globalEvents.emit('notePosted', res.createdNote);

		nextTick(() => {
			if (!isReplaced()) deleteDraft(); // JUICE
			emit('posted');
			if (postData.text && postData.text !== '') {
				const hashtags_ = mfm.parse(postData.text).map(x => x.type === 'hashtag' && x.props.hashtag).filter(x => x) as string[];
				const history = JSON.parse(miLocalStorage.getItem('hashtags') ?? '[]') as string[];
				miLocalStorage.setItem('hashtags', JSON.stringify(unique(hashtags_.concat(history))));
			}
			posting.value = false;
			if (!isReplaced()) postAccount.value = null; // JUICE

			incNotesCount();
			if (notesCount === 1) {
				claimAchievement('notes1');
			}

			const text = postData.text ?? '';
			const lowerCase = text.toLowerCase();
			if ((lowerCase.includes('love') || lowerCase.includes('❤')) && lowerCase.includes('misskey')) {
				claimAchievement('iLoveMisskey');
			}
			if ([
				'https://youtu.be/Efrlqw8ytg4',
				'https://www.youtube.com/watch?v=Efrlqw8ytg4',
				'https://m.youtube.com/watch?v=Efrlqw8ytg4',

				'https://youtu.be/XVCwzwxdHuA',
				'https://www.youtube.com/watch?v=XVCwzwxdHuA',
				'https://m.youtube.com/watch?v=XVCwzwxdHuA',

				'https://open.spotify.com/track/3Cuj0mZrlLoXx9nydNi7RB',
				'https://open.spotify.com/track/7anfcaNPQWlWCwyCHmZqNy',
				'https://open.spotify.com/track/5Odr16TvEN4my22K9nbH7l',
				'https://open.spotify.com/album/5bOlxyl4igOrp2DwVQxBco',
			].some(url => text.includes(url))) {
				claimAchievement('brainDiver');
			}

			if (renoteTargetNote.value && (renoteTargetNote.value.userId === $i.id) && text.length > 0) {
				claimAchievement('selfQuote');
			}

			const date = new Date();
			const h = date.getHours();
			const m = date.getMinutes();
			const s = date.getSeconds();
			if (h >= 0 && h <= 3) {
				claimAchievement('postedAtLateNight');
			}
			if (m === 0 && s === 0) {
				claimAchievement('postedAt0min0sec');
			}

			if (postedDraft != null) { // JUICE
				misskeyApi('notes/drafts/delete', { draftId: postedDraft.id });
			}
			if (props.freezeAfterPosted || !isReplaced()) leaveServerDraft(postedDraft, props.freezeAfterPosted); // JUICE
		});
	}).catch(err => {
		posting.value = false;
		// JUICE: 相互フォローの人が多すぎて「相互のみ」で投稿できなかったときは、わかる言葉で知らせる
		if ((err as any).code === 'TOO_MANY_MUTUAL_FOLLOWERS') {
			os.alert({
				type: 'error',
				text: i18n.ts._visibility.mutualTooManyFollowers,
			});
			return;
		}
		os.alert({
			type: 'error',
			text: err.message + '\n' + (err as any).id,
		});
	});
}

async function postAsScheduled() {
	if (props.mock) return;

	await saveServerDraft({
		isActuallyScheduled: true,
	});
}

function cancel() {
	emit('cancel');
}

function insertMention() {
	os.selectUser({ localOnly: localOnly.value, includeSelf: true }).then(user => {
		if (textareaEl.value == null) return;
		insertTextAtCursor(textareaEl.value, '@' + Misskey.acct.toString(user) + ' ');
	});
}

async function insertEmoji(ev: PointerEvent) {
	textAreaReadOnly.value = true;
	const target = ev.currentTarget ?? ev.target;
	if (target == null) return;

	// emojiPickerはダイアログが閉じずにtextareaとやりとりするので、
	// focustrapをかけているとinsertTextAtCursorが効かない
	// そのため、投稿フォームのテキストに直接注入する
	// See: https://github.com/misskey-dev/misskey/pull/14282
	//      https://github.com/misskey-dev/misskey/issues/14274

	let pos = textareaEl.value?.selectionStart ?? 0;
	let posEnd = textareaEl.value?.selectionEnd ?? text.value.length;
	emojiPicker.show(
		target as HTMLElement,
		emoji => {
			const textBefore = text.value.substring(0, pos);
			const textAfter = text.value.substring(posEnd);
			text.value = textBefore + emoji + textAfter;
			pos += emoji.length;
			posEnd += emoji.length;
		},
		() => {
			textAreaReadOnly.value = false;
			nextTick(() => {
				if (textareaEl.value) {
					textareaEl.value.focus();
					textareaEl.value.setSelectionRange(pos, posEnd);
				}
			});
		},
	);
}

async function insertMfmFunction(ev: PointerEvent) {
	if (textareaEl.value == null) return;
	let pos = textareaEl.value.selectionStart ?? 0;
	let posEnd = textareaEl.value.selectionEnd ?? text.value.length;
	mfmFunctionPicker(
		ev.currentTarget ?? ev.target,
		(tag) => {
			if (pos === posEnd) {
				text.value = `${text.value.substring(0, pos)}$[${tag} ]${text.value.substring(pos)}`;
				pos += tag.length + 3;
				posEnd = pos;
			} else {
				text.value = `${text.value.substring(0, pos)}$[${tag} ${text.value.substring(pos, posEnd)}]${text.value.substring(posEnd)}`;
				pos += tag.length + 3;
				posEnd = pos;
			}
		},
		() => {
			nextTick(() => {
				if (textareaEl.value) {
					textareaEl.value.focus();
					textareaEl.value.setSelectionRange(pos, posEnd);
				}
			});
		},
	);
}

function showActions(ev: PointerEvent) {
	os.popupMenu(postFormActions.map(action => ({
		text: action.title,
		action: () => {
			action.handler({
				text: text.value,
				cw: cw.value,
			}, (key, value) => {
				if (typeof key !== 'string' || typeof value !== 'string') return;
				if (key === 'text') { text.value = value; }
				if (key === 'cw') { useCw.value = value !== null; cw.value = value; }
			});
		},
	})), ev.currentTarget ?? ev.target);
}

const postAccount = ref<Misskey.entities.UserDetailed | null>(null);

//#region JUICE: 下書きを戻すと、投稿先(チャンネル・返信先・引用元)や公開範囲も、書いていたものも、下書きのものに置き換わる。
// 投稿しても閉じない投稿フォーム(タイムラインの上など)で、次に書いたものまで同じ投稿先・公開範囲で投稿されたり、
// 書きかけだったものが消えたりしないように、戻す前のものを覚えておいて、投稿・予約・リセットをしたら元に戻す
const replacedByServerDraft = {
	channel: targetChannel,
	reply: replyTargetNote,
	renote: renoteTargetNote,
	visibility,
	isMutualOnly,
	localOnly,
	visibleUsers,
	text,
	useCw,
	cw,
	files,
	filesToUpload: uploader.items,
	poll,
	quoteId,
	hashtags,
	withHashtags,
	isAIGenerated,
	hideFromMediaTimeline,
	isNovel,
	reactionAcceptance,
	lang,
	scheduledAt,
	account: postAccount,
};
type FormState = { [K in keyof typeof replacedByServerDraft]: (typeof replacedByServerDraft)[K]['value'] };
type Written = Pick<StoredDrafts[string]['data'], 'text' | 'useCw' | 'cw' | 'files' | 'poll' | 'quoteId'>;

let stateBeforeServerDraft: FormState | null = null;
let restoredServerDraft: Misskey.entities.NoteDraft | null = null;
/** 下書きを戻す前の、ブラウザに保存してある書きかけ(投稿先ごと)。なかったならundefined */
const storedBeforeServerDraft = new Map<string, StoredDrafts[string] | undefined>();
/** 下書きを戻している間に選び直した、「公開範囲を記憶する」で次のノートにも使う公開範囲 */
let chosenMeanwhile: Partial<FormState> = {};

/** 投稿フォームの中身を、まるごと入れ替えた(下書きを戻した・リセットした)回数。投稿の途中で入れ替わったことに気づくために使う */
let replacedCount = 0;
/** 最後にノートを送ったときの replacedCount */
let sentCount = -1;

function currentState(): FormState {
	return Object.fromEntries(Object.entries(replacedByServerDraft).map(([key, target]) => [key, target.value])) as FormState;
}

function isBlank(written: Written): boolean {
	return written.text === '' && !(written.useCw && written.cw) && written.files.length === 0 && written.poll == null && written.quoteId == null;
}

/** 内容が下書きと同じかどうか(投稿先や公開範囲などの指定は見ない) */
function hasSameContent(written: Written, draft: Misskey.entities.NoteDraft): boolean {
	return written.text.trim() === (draft.text ?? '').trim() &&
		((written.useCw && written.cw) || null) === (draft.cw ?? null) &&
		written.files.map(file => file.id).join() === (draft.files ?? []).map(file => file.id).join() &&
		(written.poll?.choices ?? []).join('\n') === (draft.poll?.choices ?? []).join('\n') &&
		(written.quoteId == null || written.quoteId === draft.renoteId);
}

/** 下書きを戻している間は、ブラウザに保存してある書きかけを書き換える前に、元のものを覚えておく */
function rememberStoredDraft(draftsData: StoredDrafts) {
	if (stateBeforeServerDraft == null || storedBeforeServerDraft.has(draftKey.value)) return;
	storedBeforeServerDraft.set(draftKey.value, draftsData[draftKey.value]);
}

/** 投稿フォームの中身を、まるごと入れ替える前に呼ぶ */
function beforeReplacing() {
	// 今まさに送っているものは、もう書きかけではない。入れ替えたあとでは片付けられないので、投稿し終わったときと同じ片付けを先にしておく
	if (posting.value && sentCount === replacedCount) {
		clear();
		deleteDraft();
		postAccount.value = null;
	}
	replacedCount++;
}

/** 下書きを戻す前に、今のものを覚えて、それを返す。続けて別の下書きを戻したときも、元に戻すのは、最初の下書きを戻す前のもの */
function enterServerDraft(draft: Misskey.entities.NoteDraft): FormState {
	// 投稿するためのアップロードの途中なら、投稿ごとやめる(post を参照)
	if (uploader.uploading.value) uploader.abortAll();
	beforeReplacing();
	restoredServerDraft = draft;

	if (stateBeforeServerDraft != null) {
		uploader.reset();
		return stateBeforeServerDraft;
	}

	stateBeforeServerDraft = currentState();
	rememberStoredDraft(JSON.parse(miLocalStorage.getItem('drafts') ?? '{}') as StoredDrafts);
	// まだアップロードしていないファイルも書きかけのほうのものなので、下書きと一緒に投稿されないようにする
	uploader.items.value = [];
	return stateBeforeServerDraft;
}

/** 「公開範囲を記憶する」にしているときに、下書きを戻している間に選び直した公開範囲を、次に書くノートにも使う(leaveServerDraft を参照) */
function keepAfterServerDraft(chosen: Partial<FormState>) {
	if (stateBeforeServerDraft != null) Object.assign(chosenMeanwhile, chosen);
}

/**
 * 下書きを戻す前のものに戻す
 * @param draft 投稿・予約・リセットをした下書き(投稿フォームに戻したときの内容)
 * @param isClosing 投稿フォームがこのあと閉じるかどうか。閉じるなら、閉じるまで、見えているものはそのままにしておく
 */
async function leaveServerDraft(draft: Misskey.entities.NoteDraft | null, isClosing = false) {
	const before = stateBeforeServerDraft;
	if (before == null) return;
	serverDraftId.value = null;

	// 「下書きに保存」しても投稿フォームの中身はそのまま残るので、その下書きと同じ内容のものは、もう書きかけではない
	const isDone = (written: Written) => isBlank(written) || (draft != null && hasSameContent(written, draft));

	if (before.filesToUpload.length === 0 && isDone(before)) {
		// 書きかけがなければ、次のノートを書き始めるところに戻す。投稿するアカウントは今のまま(投稿したあとは、もう元のアカウントに戻っている)
		Object.assign(before, { text: '', cw: null, files: [], poll: null, quoteId: null, scheduledAt: null, account: postAccount.value } satisfies Partial<FormState>);
		// チャンネル・返信・指名の投稿フォームでは、そこで使っていた公開範囲に戻す
		if (before.channel == null && before.reply == null && props.specified == null) Object.assign(before, chosenMeanwhile);
	}

	if (isClosing) {
		// ハッシュタグの指定は、ほかの投稿フォームでも使うので、下書きのものを残さない
		hashtags.value = before.hashtags;
		withHashtags.value = before.withHashtags;
	} else {
		for (const key of Object.keys(replacedByServerDraft) as (keyof FormState)[]) {
			(replacedByServerDraft[key] as Ref<unknown>).value = before[key];
		}
		// 投票は、一時的に空にしないと反映されない
		poll.value = null;
	}
	await nextTick();
	if (!isClosing) {
		poll.value = before.poll;
		// ファイルを戻すと、ファイルのほうの「小説」フラグに合わせて付いてしまうので、あとから戻す
		isNovel.value = before.isNovel;
		await nextTick();
	}

	const draftsData = JSON.parse(miLocalStorage.getItem('drafts') ?? '{}') as StoredDrafts;
	for (const [key, stored] of storedBeforeServerDraft) {
		if (stored != null && !isDone(stored.data)) {
			draftsData[key] = stored;
		} else {
			delete draftsData[key];
		}
	}
	miLocalStorage.setItem('drafts', JSON.stringify(draftsData));
	storedBeforeServerDraft.clear();
	chosenMeanwhile = {};
	stateBeforeServerDraft = null;
	restoredServerDraft = null;
}
//#endregion

async function openAccountMenu(ev: PointerEvent) {
	if (props.mock) return;

	function showDraftsDialog(scheduled: boolean) {
		const { dispose } = os.popup(defineAsyncComponent(() => import('@/components/MkNoteDraftsDialog.vue')), {
			scheduled,
		}, {
			restore: async (draft: Misskey.entities.NoteDraft) => {
				const before = enterServerDraft(draft); // JUICE
				text.value = draft.text ?? '';
				useCw.value = draft.cw != null;
				cw.value = draft.cw ?? null;
				visibility.value = draft.visibility;
				isMutualOnly.value = draft.visibility === 'specified' && draft.isMutualOnly; // JUICE
				// JUICE: 指名・相互のみの下書きは、いつも連合ありで保存している(saveServerDraft を参照)。戻したときに連合ありへ変えると、
				// そのあとで公開範囲を選び直したときに「連合なし」が外れたままになるので、下書きを戻す前の指定を使う
				// (チャンネルの投稿フォームでは、チャンネルに合わせた指定なので、ふつうの投稿を始めるときの指定を使う)
				localOnly.value = draft.visibility !== 'specified' ? draft.localOnly ?? false
					: before.channel == null ? before.localOnly
					: prefer.s.rememberNoteVisibility ? store.s.localOnly : prefer.s.defaultNoteLocalOnly;
				isAIGenerated.value = draft.isAIGenerated ?? false;
				hideFromMediaTimeline.value = draft.hideFromMediaTimeline ?? false;
				isNovel.value = draft.isNovel ?? false;
				files.value = draft.files ?? [];
				hashtags.value = draft.hashtag ?? '';
				if (draft.hashtag) withHashtags.value = true;
				poll.value = null; // JUICE: 下書きに投票がないときに、書きかけの投票が残らないようにする
				if (draft.poll) {
					// 投票を一時的に空にしないと反映されないため
					nextTick(() => {
						poll.value = {
							choices: draft.poll!.choices,
							multiple: draft.poll!.multiple,
							expiresAt: draft.poll!.expiresAt ? (new Date(draft.poll!.expiresAt)).getTime() : null,
							expiredAfter: null,
						};
					});
				}
				visibleUsers.value = [];
				if (draft.visibleUserIds != null && draft.visibleUserIds.length > 0) {
					misskeyApi('users/show', { userIds: draft.visibleUserIds }).then(users => {
						if (serverDraftId.value !== draft.id) return; // JUICE: 待っている間に、元に戻した・別の下書きを戻した
						users.forEach(u => pushVisibleUser(u));
					});
				}
				quoteId.value = draft.renoteId ?? null;
				renoteTargetNote.value = draft.renote;
				replyTargetNote.value = draft.reply;
				reactionAcceptance.value = draft.reactionAcceptance;
				scheduledAt.value = draft.scheduledAt ?? null;
				// JUICE: 返信は、指定によらず返信先と同じところ(返信先のチャンネルか、チャンネルの外)に入る。
				// 返信でなければ下書きのチャンネルに、下書きがチャンネルの外で書いたものなら、開いている投稿フォームのチャンネルに投稿する。
				// ただし、公開範囲を狭くした下書きは、チャンネルに投稿すると公開になってしまうので、チャンネルの外に投稿する
				const isLimited = draft.visibility === 'followers' || draft.visibility === 'specified';
				setTargetChannel(draft.reply != null ? draft.reply.channel : draft.channel ?? (isLimited ? null : props.channel));

				serverDraftId.value = draft.id;
			},
			cancel: () => {

			},
			closed: () => {
				dispose();
			},
		});
	}

	const items = await getAccountMenu({
		withExtraOperation: false,
		includeCurrentAccount: true,
		active: postAccount.value != null ? postAccount.value.id : $i.id,
		onChoose: (account) => {
			if (account.id === $i.id) {
				postAccount.value = null;
			} else {
				postAccount.value = account;
			}
		},
	});

	os.popupMenu([{
		type: 'button',
		text: i18n.ts._drafts.listDrafts,
		icon: 'ti ti-cloud-download',
		action: () => {
			showDraftsDialog(false);
		},
	}, {
		type: 'button',
		text: i18n.ts._drafts.listScheduledNotes,
		icon: 'ti ti-clock-down',
		action: () => {
			showDraftsDialog(true);
		},
	}, { type: 'divider' }, ...items], (ev.currentTarget ?? ev.target ?? undefined) as HTMLElement | undefined);
}

function showPerUploadItemMenu(item: UploaderItem, ev: PointerEvent) {
	const menu = uploader.getMenu(item);
	os.popupMenu(menu, ev.currentTarget ?? ev.target);
}

function showPerUploadItemMenuViaContextmenu(item: UploaderItem, ev: PointerEvent) {
	const menu = uploader.getMenu(item);
	os.contextMenu(menu, ev);
}

async function schedule() {
	const { canceled, result } = await os.inputDatetime({
		title: i18n.ts.schedulePost,
	});
	if (canceled) return;
	if (result.getTime() <= Date.now()) return;

	scheduledAt.value = result.getTime();
}

function cancelSchedule() {
	scheduledAt.value = null;
}

function showTour() {
	if (textareaEl.value == null ||
		footerEl.value == null ||
		accountMenuEl.value == null ||
		visibilityButton.value == null ||
		otherSettingsButton.value == null ||
		submitButtonEl.value == null) {
		return;
	}

	startTour([{
		element: textareaEl.value,
		title: i18n.ts._postForm._howToUse.content_title,
		description: i18n.ts._postForm._howToUse.content_description,
	}, {
		element: footerEl.value,
		title: i18n.ts._postForm._howToUse.toolbar_title,
		description: i18n.ts._postForm._howToUse.toolbar_description,
	}, {
		element: accountMenuEl.value,
		title: i18n.ts._postForm._howToUse.account_title,
		description: i18n.ts._postForm._howToUse.account_description,
	}, {
		element: visibilityButton.value,
		title: i18n.ts._postForm._howToUse.visibility_title,
		description: i18n.ts._postForm._howToUse.visibility_description,
	}, {
		element: otherSettingsButton.value,
		title: i18n.ts._postForm._howToUse.menu_title,
		description: i18n.ts._postForm._howToUse.menu_description,
	}, {
		element: submitButtonEl.value,
		title: i18n.ts._postForm._howToUse.submit_title,
		description: i18n.ts._postForm._howToUse.submit_description,
	}]).then(() => {
		closeTip('postForm');
	});
}

onMounted(() => {
	if (props.autofocus) {
		focus();

		nextTick(() => {
			focus();
		});
	}

	if (textareaEl.value) textAutocomplete = new Autocomplete(textareaEl.value, text);
	if (cwInputEl.value) cwAutocomplete = new Autocomplete(cwInputEl.value, cw);
	if (hashtagsInputEl.value) hashtagAutocomplete = new Autocomplete(hashtagsInputEl.value, hashtags);

	nextTick(() => {
		// 書きかけの投稿を復元
		if (!props.instant && !props.mention && !props.specified && !props.mock) {
			const draft = JSON.parse(miLocalStorage.getItem('drafts') ?? '{}')[draftKey.value] as StoredDrafts[string] | undefined;
			if (draft != null) {
				text.value = draft.data.text;
				useCw.value = draft.data.useCw;
				cw.value = draft.data.cw;
				visibility.value = draft.data.visibility;
				isMutualOnly.value = draft.data.visibility === 'specified' && draft.data.isMutualOnly === true;
				localOnly.value = draft.data.localOnly;
				isAIGenerated.value = draft.data.isAIGenerated ?? false;
				hideFromMediaTimeline.value = draft.data.hideFromMediaTimeline ?? false;
				isNovel.value = draft.data.isNovel ?? false;
				files.value = (draft.data.files || []).filter(draftFile => draftFile);
				if (draft.data.poll) {
					poll.value = draft.data.poll;
				}
				if (draft.data.visibleUserIds) {
					misskeyApi('users/show', { userIds: draft.data.visibleUserIds }).then(users => {
						users.forEach(u => pushVisibleUser(u));
					});
				}
				quoteId.value = draft.data.quoteId;
				reactionAcceptance.value = draft.data.reactionAcceptance;
				scheduledAt.value = draft.data.scheduledAt ?? null;
			}
		}

		// 削除して編集
		if (props.initialNote) {
			const init = props.initialNote;
			text.value = init.text ? init.text : '';
			useCw.value = init.cw != null;
			cw.value = init.cw ?? null;
			visibility.value = init.visibility;
			isMutualOnly.value = init.visibility === 'specified' && init.isMutualOnly === true;
			localOnly.value = init.localOnly ?? false;
			isAIGenerated.value = init.isAIGenerated ?? false;
			hideFromMediaTimeline.value = init.hideFromMediaTimeline ?? false;
			isNovel.value = init.isNovel ?? false;
			files.value = init.files ?? [];
			if (init.poll) {
				poll.value = {
					choices: init.poll.choices.map(x => x.text),
					multiple: init.poll.multiple,
					expiresAt: init.poll.expiresAt ? (new Date(init.poll.expiresAt)).getTime() : null,
					expiredAfter: null,
				};
			}
			// JUICE: 相互のみのノートの宛先は、投稿し直すときにサーバーが決め直す
			if (init.visibleUserIds && !isMutualOnly.value) {
				misskeyApi('users/show', { userIds: init.visibleUserIds }).then(users => {
					users.forEach(u => pushVisibleUser(u));
				});
			}
			quoteId.value = renoteTargetNote.value ? renoteTargetNote.value.id : null;
			reactionAcceptance.value = init.reactionAcceptance;

			// JUICE: text等の変更監視によるsaveDraft()はこの直後のwatchForDraft()以降でしか
			// 発火しないため、ここで一度だけ明示的に保存しておかないと、元ノートは既に
			// サーバーから削除済みなのに、ユーザーが何も編集しないまま閉じた場合に
			// 内容を一切復元できなくなってしまう
			saveDraft();
		}

		nextTick(() => watchForDraft());
	});
});

onBeforeUnmount(() => {
	uploader.abortAll();
	if (textAutocomplete) {
		textAutocomplete.detach();
	}
	if (cwAutocomplete) {
		cwAutocomplete.detach();
	}
	if (hashtagAutocomplete) {
		hashtagAutocomplete.detach();
	}
});

async function canClose() {
	// JUICE: 戻した下書きの裏に残っている書きかけの、まだアップロードしていないファイルも、閉じると消える
	if (!uploader.allItemsUploaded.value || (stateBeforeServerDraft != null && stateBeforeServerDraft.filesToUpload.length > 0)) {
		const { canceled } = await os.confirm({
			type: 'question',
			text: i18n.ts._postForm.quitInspiteOfThereAreUnuploadedFilesConfirm,
			okText: i18n.ts.yes,
			cancelText: i18n.ts.no,
		});
		if (canceled) return false;
	}

	// JUICE: 「削除して編集」は開いた時点で元のノートが既にサーバーから削除済みのため、
	// 誤操作でこのフォームを閉じてしまうと編集内容を失ったと誤解しやすい。閉じる前に
	// ワンクッション確認を挟む。内容自体は既存のsaveDraft機構により閉じても下書きとして残る
	if (props.initialNote != null) {
		const { canceled } = await os.confirm({
			type: 'question',
			text: i18n.ts._postForm.quitInspiteOfDeleteAndEditConfirm,
			okText: i18n.ts.yes,
			cancelText: i18n.ts.no,
		});
		if (canceled) return false;
	}

	return true;
}

defineExpose({
	clear,
	abortUploader: () => uploader.abortAll(),
	canClose,
});
</script>

<style lang="scss" module>
.root {
	position: relative;
	container-type: inline-size;
}

//#region header
.header {
	z-index: 1000;
	min-height: 50px;
	display: flex;
	flex-wrap: nowrap;
	gap: 4px;
}

.headerLeft {
	display: flex;
	flex: 1;
	flex-wrap: nowrap;
	align-items: center;
	gap: 6px;
	padding-left: 12px;
}

.cancel {
	padding: 8px;
}

.avatar {
	display: block;
	width: 28px;
	height: 28px;
	margin: auto;
	object-fit: cover;
}

.headerRight {
	display: flex;
	min-height: 48px;
	font-size: 0.9em;
	flex-wrap: nowrap;
	align-items: center;
	margin-left: auto;
	gap: 4px;
	overflow: clip;
	padding-left: 4px;
}

.submit {
	margin: 12px 12px 12px 6px;
	vertical-align: bottom;

	&:focus-visible {
		outline: none;

		> .submitInner {
			outline: 2px solid var(--MI_THEME-fgOnAccent);
			outline-offset: -4px;
		}
	}

	&:disabled {
		opacity: 0.7;
	}

	&.posting {
		cursor: wait;
	}

	&:not(:disabled):hover {
		> .submitInner {
			background: linear-gradient(90deg, hsl(from var(--MI_THEME-accent) h s calc(l + 5)), hsl(from var(--MI_THEME-accent) h s calc(l + 5)));
		}
	}

	&:not(:disabled):active {
		> .submitInner {
			background: linear-gradient(90deg, hsl(from var(--MI_THEME-accent) h s calc(l + 5)), hsl(from var(--MI_THEME-accent) h s calc(l + 5)));
		}
	}
}

.colorBar {
	position: absolute;
	top: 0px;
	left: 12px;
	width: 5px;
	height: 100% ;
	border-radius: 999px;
	pointer-events: none;
}

.submitInner {
	padding: 0 12px;
	line-height: 34px;
	font-weight: bold;
	border-radius: 6px;
	min-width: 90px;
	box-sizing: border-box;
	color: var(--MI_THEME-fgOnAccent);
	background: linear-gradient(90deg, var(--MI_THEME-buttonGradateA), var(--MI_THEME-buttonGradateB));
}

.headerRightItem {
	margin: 0;
	padding: 8px;
	border-radius: 6px;

	&:hover {
		background: light-dark(rgba(0, 0, 0, 0.05), rgba(255, 255, 255, 0.05));
	}

	&:disabled {
		background: none;
	}

	&.danger {
		color: #ff2a2a;
	}
}

.headerRightButtonText {
	padding-left: 6px;
}

.visibility {
	overflow: clip;
	text-overflow: ellipsis;
	white-space: nowrap;
	max-width: 210px;

	&:enabled {
		> .headerRightButtonText {
			opacity: 0.8;
		}
	}
}
//#endregion

.preview {
	padding: 16px 20px 0 20px;
	min-height: 75px;
	max-height: 150px;
	overflow: auto;
	background-size: auto auto;
}

html[data-color-scheme=dark] .preview {
	background-image: repeating-linear-gradient(135deg, transparent, transparent 5px, #0004 5px, #0004 10px);
}

html[data-color-scheme=light] .preview {
	background-image: repeating-linear-gradient(135deg, transparent, transparent 5px, #00000005 5px, #00000005 10px);
}

.targetNote {
	padding: 0 20px 16px 20px;
}

.withQuote {
	margin: 0 0 8px 0;
	color: var(--MI_THEME-accent);
}

.toSpecified {
	padding: 6px 24px;
	margin-bottom: 8px;
	overflow: auto;
	white-space: nowrap;
}

/* JUICE: 相互のみのときに宛先の代わりに出す説明は長いので、横にスクロールさせずに折り返す */
.toMutualOnly {
	display: flex;
	align-items: center;
	gap: 8px;
	font-size: 90%;
	white-space: normal;
}

.visibleUsers {
	display: inline;
	top: -1px;
	font-size: 14px;
}

.visibleUser {
	margin-right: 14px;
	padding: 8px 0 8px 8px;
	border-radius: 8px;
	background: light-dark(rgba(0, 0, 0, 0.1), rgba(255, 255, 255, 0.1));
}

.hasNotSpecifiedMentions {
	margin: 0 20px 16px 20px;
}

.scheduledAt {
	margin: 0 20px 16px 20px;
}

/* JUICE */
.outsideChannel {
	margin: 0 20px 16px 20px;
}

.showHowToUse {
	margin: 0 20px 16px 20px;
}

.cw,
.hashtags,
.text {
	display: block;
	box-sizing: border-box;
	padding: 0 24px;
	margin: 0;
	width: 100%;
	font-size: 110%;
	border: none;
	border-radius: 0;
	background: transparent;
	color: var(--MI_THEME-fg);
	font-family: inherit;

	&:focus {
		outline: none;
	}

	&:disabled {
		opacity: 0.5;
	}
}

.cwOuter {
	width: 100%;
	position: relative;
}

.cw {
	z-index: 1;
	padding-bottom: 8px;
	border-bottom: solid 0.5px var(--MI_THEME-divider);
}

.cwTextCount {
	position: absolute;
	top: 0;
	right: 2px;
	padding: 2px 6px;
	font-size: .9em;
	color: var(--MI_THEME-warn);
	border-radius: 6px;
	max-width: 100%;
	min-width: 1.6em;
	text-align: center;

	&.cwTextOver {
		color: #ff2a2a;
	}
}

.hashtags {
	z-index: 1;
	padding-top: 8px;
	padding-bottom: 8px;
	border-top: solid 0.5px var(--MI_THEME-divider);
}

.textOuter {
	width: 100%;
	position: relative;

	&.withCw {
		padding-top: 8px;
	}
}

.text {
	max-width: 100%;
	min-width: 100%;
	width: 100%;
	min-height: 90px;
	max-height: 500px;
	field-sizing: content;
}

.textCount {
	position: absolute;
	top: 0;
	right: 2px;
	padding: 4px 6px;
	font-size: .9em;
	color: var(--MI_THEME-warn);
	border-radius: 6px;
	min-width: 1.6em;
	text-align: center;

	&.textOver {
		color: #ff2a2a;
	}
}

.footer {
	display: flex;
	padding: 0 16px 16px 16px;
	font-size: 1em;
}

.footerLeft {
	flex: 1;
	display: grid;
	grid-auto-flow: row;
	grid-template-columns: repeat(auto-fill, minmax(42px, 1fr));
	grid-auto-rows: 40px;
}

.footerRight {
	flex: 0;
	margin-left: auto;
	display: grid;
	grid-auto-flow: row;
	grid-template-columns: repeat(auto-fill, minmax(42px, 1fr));
	grid-auto-rows: 40px;
	direction: rtl;
}

.footerButton {
	display: inline-block;
	padding: 0;
	margin: 0;
	font-size: 1em;
	width: auto;
	height: 100%;
	border-radius: 6px;

	&:hover {
		background: light-dark(rgba(0, 0, 0, 0.05), rgba(255, 255, 255, 0.05));
	}

	&.footerButtonActive {
		color: var(--MI_THEME-accent);
	}

	// JUICE: 本家に無いJUICE独自ボタンであることを示すため、小さいオレンジジュースのグラスの
	// SVG(juice-glass.svg、MkPageHeader.tabs.vueのタブバッジと同じアセット)をボタンの角に重ねる
	&.footerButtonJuice {
		position: relative;
	}
}

.footerButtonJuiceBadge {
	position: absolute;
	bottom: 4px;
	right: 4px;
	width: 13px;
	height: 13px;
	pointer-events: none;
}

// JUICE: ti-aiは「AI」の文字を描いた線画のため、他のfooterButtonの単一記号アイコン
// (ti-photo-plus等、24x24のボックスをほぼ埋める)と同じfont-sizeでも余白が多く小さく見える。
// このボタンだけ少し拡大する
// JUICE: font-sizeで拡大すると、アイコン自身のレイアウト用ボックスも一緒に広がり、
// footerButtonの幅(width: auto、中身にフィットするサイズ)が他のfooterButtonより
// 広くなってツールバーの並びがガタつく(実機で確認済み)ため、レイアウトに影響しない
// transform: scale()で見た目だけ拡大する
.aiGeneratedButtonIcon {
	display: inline-block;
	transform: scale(1.5);
}

.previewButtonActive {
	color: var(--MI_THEME-accent);
}

@container (max-width: 500px) {
	.headerRight {
		font-size: .9em;
	}

	.headerRightButtonText {
		display: none;
	}

	.visibility {
		overflow: initial;
	}

	.submit {
		margin: 8px 8px 8px 4px;
	}

	.toSpecified {
		padding: 6px 16px;
	}

	.preview {
		padding: 16px 14px 0 14px;
	}
	.cw,
	.hashtags,
	.text {
		padding: 0 16px;
	}

	.text {
		min-height: 80px;
	}

	.footer {
		padding: 0 8px 8px 8px;
	}
}

@container (max-width: 350px) {
	.footer {
		font-size: 0.9em;
	}

	.footerLeft {
		grid-template-columns: repeat(auto-fill, minmax(38px, 1fr));
	}

	.footerRight {
		grid-template-columns: repeat(auto-fill, minmax(38px, 1fr));
	}

	.headerRight {
		gap: 0;
	}

}
</style>
