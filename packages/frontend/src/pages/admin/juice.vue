<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader :actions="headerActions" :tabs="headerTabs">
	<div class="_spacer" style="--MI_SPACER-w: 700px; --MI_SPACER-min: 16px; --MI_SPACER-max: 32px;">
		<SearchMarker path="/admin/juice" :label="i18n.ts.juice" :keywords="['juice']" icon="ti ti-droplet">
			<div class="_gaps_m">
				<SearchMarker v-slot="slotProps">
					<MkFolder :defaultOpen="slotProps.isParentOfTarget">
						<template #label><SearchLabel>{{ i18n.ts._juice.approvalSignup }}</SearchLabel></template>

						<div class="_gaps_m">
							<SearchMarker>
								<MkSwitch v-model="approvalRequiredForSignup">
									<template #label><SearchLabel>{{ i18n.ts._juice.approvalRequiredForSignup }}</SearchLabel></template>
								</MkSwitch>
							</SearchMarker>

							<SearchMarker>
								<MkSwitch v-model="signupReasonRequired" :disabled="!approvalRequiredForSignup">
									<template #label><SearchLabel>{{ i18n.ts._juice.signupReasonRequired }}</SearchLabel></template>
								</MkSwitch>
							</SearchMarker>

							<SearchMarker>
								<MkInput v-model="signupReasonMaxLength" type="number" :min="1" :disabled="!approvalRequiredForSignup">
									<template #label><SearchLabel>{{ i18n.ts._juice.signupReasonMaxLength }}</SearchLabel></template>
								</MkInput>
							</SearchMarker>

							<SearchMarker>
								<MkSwitch v-model="invitationRegistrationEnabled">
									<template #label><SearchLabel>{{ i18n.ts._juice.invitationRegistrationEnabled }}</SearchLabel></template>
									<template #caption>{{ i18n.ts._juice.invitationRegistrationEnabledCaption }}</template>
								</MkSwitch>
							</SearchMarker>
						</div>
					</MkFolder>
				</SearchMarker>

				<SearchMarker v-slot="slotProps">
					<MkFolder :defaultOpen="slotProps.isParentOfTarget">
						<template #label><SearchLabel>{{ i18n.ts._juice.followApprovalDefault }}</SearchLabel></template>

						<div class="_gaps_m">
							<div><SearchText>{{ i18n.ts._juice.followApprovalDefaultDescription }}</SearchText></div>
							<!-- JUICE: v-forの中ではSearchMarker・SearchLabelを使わない(検索インデックスの作成は式を静的に評価するため、setting.labelを読めない) -->
							<div v-for="setting in followApprovalDefaults" :key="setting.key" class="_gaps_s">
								<MkSelect v-model="setting.mode" :items="followApprovalDefaultModes">
									<template #label>{{ setting.label }}</template>
									<template #caption>{{ setting.caption }}</template>
								</MkSelect>
								<MkInput v-if="setting.mode === 'custom'" v-model="setting.amount" type="number" :min="1 / FOLLOW_APPROVAL_UNIT_SECONDS[setting.unit]" :max="FOLLOW_APPROVAL_MAX_SECONDS / FOLLOW_APPROVAL_UNIT_SECONDS[setting.unit]" step="any">
									<template #label>{{ i18n.ts._followApproval.period }}</template>
									<template #suffix>{{ setting.unit === 'day' ? i18n.ts._time.day : i18n.ts._time.hour }}</template>
									<template v-if="followApprovalPeriodToSeconds(setting.amount, setting.unit) == null" #caption>{{ i18n.ts._followApproval.invalidPeriod }}</template>
								</MkInput>
								<MkSelect v-if="setting.mode === 'custom'" v-model="setting.unit" :items="followApprovalDefaultUnits">
									<template #label>{{ i18n.ts._followApproval.unit }}</template>
								</MkSelect>
							</div>
						</div>
					</MkFolder>
				</SearchMarker>

				<!-- JUICE: 運営の承認が要るインポートの種類(設定 → アカウントのデータ) -->
				<SearchMarker v-slot="slotProps">
					<MkFolder :defaultOpen="slotProps.isParentOfTarget">
						<template #label><SearchLabel>{{ i18n.ts._importRequest.settingsTitle }}</SearchLabel></template>

						<div class="_gaps_m">
							<MkInfo>{{ i18n.ts._importRequest.settingsDescription }}</MkInfo>
							<SearchMarker v-for="type in IMPORT_APPROVAL_TYPES" :key="type">
								<MkSwitch :modelValue="importApprovalRequiredTypes.includes(type)" @update:modelValue="v => setImportApprovalRequired(type, v)">
									<template #label><SearchLabel>{{ i18n.ts._importRequest._types[type] }}</SearchLabel></template>
								</MkSwitch>
							</SearchMarker>
						</div>
					</MkFolder>
				</SearchMarker>

				<SearchMarker v-slot="slotProps">
					<MkFolder :defaultOpen="slotProps.isParentOfTarget">
						<template #label><SearchLabel>{{ i18n.ts._juice.exploreOtherServers }}</SearchLabel></template>

						<div class="_gaps_m">
							<SearchMarker>
								<MkSwitch v-model="exploreOtherServersEnabled">
									<template #label><SearchLabel>{{ i18n.ts._juice.exploreOtherServersEnabled }}</SearchLabel></template>
									<template #caption>{{ i18n.ts._juice.exploreOtherServersEnabledCaption }}</template>
								</MkSwitch>
							</SearchMarker>
						</div>
					</MkFolder>
				</SearchMarker>

				<SearchMarker v-slot="slotProps">
					<MkFolder :defaultOpen="slotProps.isParentOfTarget">
						<template #label><SearchLabel>{{ i18n.ts._juice.emailSettings }}</SearchLabel></template>

						<div class="_gaps_m">
							<SearchMarker>
								<MkSelect v-model="defaultEmailLang" :items="langs.map(x => ({ label: x[1], value: x[0] }))">
									<template #label><SearchLabel>{{ i18n.ts._juice.defaultEmailLang }}</SearchLabel></template>
									<template #caption>{{ i18n.ts._juice.defaultEmailLangCaption }}</template>
								</MkSelect>
							</SearchMarker>

							<SearchMarker>
								<MkSwitch v-model="blockEmailDotAliasRegistration">
									<template #label><SearchLabel>{{ i18n.ts._juice.blockEmailDotAliasRegistration }}</SearchLabel></template>
									<template #caption>{{ i18n.ts._juice.blockEmailDotAliasRegistrationCaption }}</template>
								</MkSwitch>
							</SearchMarker>

							<SearchMarker>
								<MkSwitch v-model="blockEmailPlusAliasRegistration">
									<template #label><SearchLabel>{{ i18n.ts._juice.blockEmailPlusAliasRegistration }}</SearchLabel></template>
									<template #caption>{{ i18n.ts._juice.blockEmailPlusAliasRegistrationCaption }}</template>
								</MkSwitch>
							</SearchMarker>

							<!-- JUICE: 使い捨てメールアドレスのドメインの一覧(disposable-email-domains)で断る -->
							<SearchMarker>
								<MkSwitch v-model="disposableEmailBlocklistEnabled">
									<template #label><SearchLabel>{{ i18n.ts._juice.disposableEmailBlocklistEnabled }}</SearchLabel></template>
									<template #caption>
										{{ i18n.ts._juice.disposableEmailBlocklistEnabledCaption }}
										<a href="https://github.com/disposable-email-domains/disposable-email-domains" target="_blank" rel="noopener" class="_link">disposable-email-domains</a>
										<br>
										<template v-if="disposableEmailBlocklistStatus.fetchedAt != null">{{ i18n.tsx._juice.disposableEmailBlocklistStatus({ n: disposableEmailBlocklistStatus.count }) }} <MkTime :time="disposableEmailBlocklistStatus.fetchedAt" mode="detail"/></template>
										<template v-else>{{ i18n.ts._juice.disposableEmailBlocklistNotFetched }}</template>
									</template>
								</MkSwitch>
							</SearchMarker>

							<SearchMarker>
								<MkTextarea v-model="disposableEmailAllowDomainsInput">
									<template #label><SearchLabel>{{ i18n.ts._juice.disposableEmailAllowDomains }}</SearchLabel></template>
									<template #caption>{{ i18n.ts._juice.disposableEmailAllowDomainsCaption }}</template>
								</MkTextarea>
							</SearchMarker>
						</div>
					</MkFolder>
				</SearchMarker>

				<SearchMarker v-slot="slotProps">
					<MkFolder :defaultOpen="slotProps.isParentOfTarget">
						<template #label><SearchLabel>{{ i18n.ts._juice.emojiRequest }}</SearchLabel></template>

						<div class="_gaps_m">
							<SearchMarker>
								<MkSwitch v-model="emojiRequestEnabled">
									<template #label><SearchLabel>{{ i18n.ts._juice.emojiRequestEnabled }}</SearchLabel></template>
									<template #caption>{{ i18n.ts._juice.emojiRequestEnabledCaption }}</template>
								</MkSwitch>
							</SearchMarker>
							<!-- JUICE: 申請フォームでカテゴリ・タグ・ライセンスの入力を必須にするか(既定は任意) -->
							<SearchMarker>
								<MkSwitch v-model="emojiRequestRequireCategory">
									<template #label><SearchLabel>{{ i18n.ts._juice.emojiRequestRequireCategory }}</SearchLabel></template>
								</MkSwitch>
							</SearchMarker>
							<SearchMarker>
								<MkSwitch v-model="emojiRequestRequireTags">
									<template #label><SearchLabel>{{ i18n.ts._juice.emojiRequestRequireTags }}</SearchLabel></template>
								</MkSwitch>
							</SearchMarker>
							<SearchMarker>
								<MkSwitch v-model="emojiRequestRequireLicense">
									<template #label><SearchLabel>{{ i18n.ts._juice.emojiRequestRequireLicense }}</SearchLabel></template>
								</MkSwitch>
							</SearchMarker>
						</div>
					</MkFolder>
				</SearchMarker>

				<SearchMarker v-slot="slotProps">
					<MkFolder :defaultOpen="slotProps.isParentOfTarget">
						<template #label><SearchLabel>{{ i18n.ts._juice.avatarDecorationRequest }}</SearchLabel></template>

						<div class="_gaps_m">
							<SearchMarker>
								<MkSwitch v-model="avatarDecorationRequestEnabled">
									<template #label><SearchLabel>{{ i18n.ts._juice.avatarDecorationRequestEnabled }}</SearchLabel></template>
									<template #caption>{{ i18n.ts._juice.avatarDecorationRequestEnabledCaption }}</template>
								</MkSwitch>
							</SearchMarker>
							<!-- JUICE: 申請フォームでカテゴリ・説明の入力を必須にするか(既定は任意) -->
							<SearchMarker>
								<MkSwitch v-model="avatarDecorationRequestRequireCategory">
									<template #label><SearchLabel>{{ i18n.ts._juice.avatarDecorationRequestRequireCategory }}</SearchLabel></template>
								</MkSwitch>
							</SearchMarker>
							<SearchMarker>
								<MkSwitch v-model="avatarDecorationRequestRequireDescription">
									<template #label><SearchLabel>{{ i18n.ts._juice.avatarDecorationRequestRequireDescription }}</SearchLabel></template>
								</MkSwitch>
							</SearchMarker>
						</div>
					</MkFolder>
				</SearchMarker>

				<!-- JUICE: リモートのユーザーのアイコンのデコレーション(Misskey系のサーバーのユーザーだけ) -->
				<SearchMarker v-slot="slotProps">
					<MkFolder :defaultOpen="slotProps.isParentOfTarget">
						<template #label><SearchLabel>{{ i18n.ts._juice.remoteAvatarDecorations }}</SearchLabel></template>

						<div class="_gaps_m">
							<SearchMarker>
								<MkSwitch v-model="remoteAvatarDecorationsEnabled">
									<template #label><SearchLabel>{{ i18n.ts._juice.remoteAvatarDecorationsEnabled }}</SearchLabel></template>
									<template #caption>{{ i18n.ts._juice.remoteAvatarDecorationsEnabledCaption }}</template>
								</MkSwitch>
							</SearchMarker>
						</div>
					</MkFolder>
				</SearchMarker>

				<SearchMarker v-slot="slotProps">
					<MkFolder :defaultOpen="slotProps.isParentOfTarget">
						<template #label><SearchLabel>{{ i18n.ts._juice.ranking }}</SearchLabel></template>

						<div class="_gaps_m">
							<SearchMarker>
								<MkInput v-model="rankingAggregationPeriodHours" type="number" :min="1">
									<template #label><SearchLabel>{{ i18n.ts._juice.rankingPeriodHours }}</SearchLabel></template>
								</MkInput>
							</SearchMarker>
							<SearchMarker>
								<MkInput v-model="rankingDisplayCount" type="number" :min="1" :max="100">
									<template #label><SearchLabel>{{ i18n.ts._juice.rankingDisplayCount }}</SearchLabel></template>
								</MkInput>
							</SearchMarker>
						</div>
					</MkFolder>
				</SearchMarker>

				<SearchMarker v-slot="slotProps">
					<MkFolder :defaultOpen="slotProps.isParentOfTarget">
						<template #label><SearchLabel>{{ i18n.ts._juice.relayTimeline }}</SearchLabel></template>

						<div class="_gaps_m">
							<SearchMarker>
								<MkSwitch v-model="relayTimelineEnabled">
									<template #label><SearchLabel>{{ i18n.ts._juice.relayTimelineEnabled }}</SearchLabel></template>
									<template #caption>{{ i18n.ts._juice.relayTimelineEnabledCaption }}</template>
								</MkSwitch>
							</SearchMarker>
						</div>
					</MkFolder>
				</SearchMarker>

				<SearchMarker v-slot="slotProps">
					<MkFolder :defaultOpen="slotProps.isParentOfTarget">
						<template #label><SearchLabel>{{ i18n.ts._juice.mediaTimeline }}</SearchLabel></template>

						<div class="_gaps_m">
							<SearchMarker>
								<MkSwitch v-model="mediaTimelineEnabled">
									<template #label><SearchLabel>{{ i18n.ts._juice.mediaTimelineEnabled }}</SearchLabel></template>
									<template #caption>{{ i18n.ts._juice.mediaTimelineEnabledCaption }}</template>
								</MkSwitch>
							</SearchMarker>
						</div>
					</MkFolder>
				</SearchMarker>

				<SearchMarker v-slot="slotProps">
					<MkFolder :defaultOpen="slotProps.isParentOfTarget">
						<template #label><SearchLabel>{{ i18n.ts._juice.midiPlayer }}</SearchLabel></template>

						<div class="_gaps_m">
							<SearchMarker>
								<MkInput v-model="midiPlayerMaxSizeKb" type="number" :min="1">
									<template #label><SearchLabel>{{ i18n.ts._juice.midiPlayerMaxSize }}</SearchLabel></template>
									<template #caption>{{ i18n.ts._juice.midiPlayerMaxSizeCaption }}</template>
								</MkInput>
							</SearchMarker>
						</div>
					</MkFolder>
				</SearchMarker>

				<SearchMarker v-slot="slotProps">
					<MkFolder :defaultOpen="slotProps.isParentOfTarget">
						<template #label><SearchLabel>{{ i18n.ts._drawRoom.title }}</SearchLabel></template>

						<div class="_gaps_m">
							<SearchMarker>
								<MkSwitch v-model="drawRoomEnabled">
									<template #label><SearchLabel>{{ i18n.ts._drawRoom.enabled }}</SearchLabel></template>
									<template #caption>{{ i18n.ts._drawRoom.enabledCaption }}</template>
								</MkSwitch>
							</SearchMarker>
							<!-- JUICE: 1つの部屋の全員の線のデータ量の合計の上限 -->
							<SearchMarker>
								<MkInput v-model="drawRoomMaxRoomMegabytes" type="number" :min="16" :max="512">
									<template #label><SearchLabel>{{ i18n.ts._drawRoom.maxRoomMegabytes }}</SearchLabel></template>
									<template #suffix>MB</template>
									<template #caption>{{ i18n.ts._drawRoom.maxRoomMegabytesCaption }}</template>
								</MkInput>
							</SearchMarker>
						</div>
					</MkFolder>
				</SearchMarker>

				<SearchMarker v-slot="slotProps">
					<MkFolder :defaultOpen="slotProps.isParentOfTarget">
						<template #label><SearchLabel>{{ i18n.ts._juice.latex }}</SearchLabel></template>

						<div class="_gaps_m">
							<SearchMarker>
								<MkSwitch v-model="latexEnabled">
									<template #label><SearchLabel>{{ i18n.ts._juice.latexEnabled }}</SearchLabel></template>
									<template #caption>{{ i18n.ts._juice.latexEnabledCaption }}</template>
								</MkSwitch>
							</SearchMarker>
						</div>
					</MkFolder>
				</SearchMarker>

				<SearchMarker v-slot="slotProps">
					<MkFolder :defaultOpen="slotProps.isParentOfTarget">
						<template #label><SearchLabel>{{ i18n.ts._juice.reactionPiggyback }}</SearchLabel></template>

						<div class="_gaps_m">
							<SearchMarker>
								<MkSwitch v-model="reactionPiggybackOnRemoteEnabled">
									<template #label><SearchLabel>{{ i18n.ts._juice.reactionPiggybackOnRemoteEnabled }}</SearchLabel></template>
									<template #caption>{{ i18n.ts._juice.reactionPiggybackOnRemoteEnabledCaption }}</template>
								</MkSwitch>
							</SearchMarker>

							<MkInfo v-if="reactionPiggybackOnRemoteEnabled" warn>
								<div class="_gaps_s">
									<div>{{ i18n.ts._aboutJuice.reactionPiggybackOnRemoteWarningLicense }}</div>
									<I18n :src="i18n.ts._aboutJuice.reactionPiggybackOnRemoteWarningTestNotice" tag="div">
										<template #juiceServer>
											<a href="https://mk-juice.dev" target="_blank" rel="noopener" class="_link">{{ i18n.ts._aboutJuice.reactionPiggybackOnRemoteWarningTestNoticeLinkText }}</a>
										</template>
									</I18n>
								</div>
							</MkInfo>
						</div>
					</MkFolder>
				</SearchMarker>

				<SearchMarker v-slot="slotProps">
					<MkFolder :defaultOpen="slotProps.isParentOfTarget">
						<template #label><SearchLabel>{{ i18n.ts._juice.aiGeneratedFallbackCw }}</SearchLabel></template>

						<div class="_gaps_m">
							<SearchMarker>
								<MkSwitch v-model="aiGeneratedFallbackCwEnabled">
									<template #label><SearchLabel>{{ i18n.ts._juice.aiGeneratedFallbackCwEnabled }}</SearchLabel></template>
									<template #caption>{{ i18n.ts._juice.aiGeneratedFallbackCwEnabledCaption }}</template>
								</MkSwitch>
							</SearchMarker>
						</div>
					</MkFolder>
				</SearchMarker>

				<SearchMarker v-slot="slotProps">
					<MkFolder :defaultOpen="slotProps.isParentOfTarget">
						<template #label><SearchLabel>{{ i18n.ts._juice.novelFallbackCw }}</SearchLabel></template>

						<div class="_gaps_m">
							<SearchMarker>
								<MkSwitch v-model="novelFallbackCwEnabled">
									<template #label><SearchLabel>{{ i18n.ts._juice.novelFallbackCwEnabled }}</SearchLabel></template>
									<template #caption>{{ i18n.ts._juice.novelFallbackCwEnabledCaption }}</template>
								</MkSwitch>
							</SearchMarker>
						</div>
					</MkFolder>
				</SearchMarker>

				<SearchMarker v-slot="slotProps">
					<MkFolder :defaultOpen="slotProps.isParentOfTarget">
						<template #label><SearchLabel>{{ i18n.ts._juice.oauthLogin }}</SearchLabel></template>
						<template #caption><SearchText>{{ i18n.ts._juice.oauthLoginCaption }}</SearchText></template>

						<div class="_gaps_m">
							<MkInfo>
								{{ i18n.ts._juice.oauthLoginRedirectUriInfo }}
								<div class="_monospace" :class="$style.redirectUri">{{ oauthRedirectUris.link }}</div>
								<div class="_monospace" :class="$style.redirectUri">{{ oauthRedirectUris.signin }}</div>
							</MkInfo>

							<SearchMarker v-for="provider in oauthProviders" :key="provider" :keywords="[provider]">
								<MkFolder>
									<template #icon><i :class="oauthProviderIcon(provider)"></i></template>
									<template #label>{{ oauthProviderLabel(provider) }}</template>
									<template #suffix><i v-if="oauthSettings[provider].enabled.value" class="ti ti-check" style="color: var(--MI_THEME-success)"></i></template>

									<div class="_gaps_m">
										<MkInfo>{{ oauthProviderScopeInfo(provider) }}</MkInfo>
										<MkSwitch v-model="oauthSettings[provider].enabled.value">
											<template #label>{{ i18n.tsx._juice.oauthLoginProviderEnabled({ provider: oauthProviderLabel(provider) }) }}</template>
										</MkSwitch>
										<MkInput v-model="oauthSettings[provider].clientId.value" :disabled="!oauthSettings[provider].enabled.value">
											<template #prefix><i class="ti ti-key"></i></template>
											<template #label>{{ i18n.ts._juice.oauthClientId }}</template>
										</MkInput>
										<MkInput v-model="oauthSettings[provider].clientSecret.value" :disabled="!oauthSettings[provider].enabled.value">
											<template #prefix><i class="ti ti-key"></i></template>
											<template #label>{{ i18n.ts._juice.oauthClientSecret }}</template>
										</MkInput>
									</div>
								</MkFolder>
							</SearchMarker>
						</div>
					</MkFolder>
				</SearchMarker>

				<SearchMarker v-slot="slotProps">
					<MkFolder :defaultOpen="slotProps.isParentOfTarget">
						<template #label><SearchLabel>{{ i18n.ts._contactForm._settings.title }}</SearchLabel></template>

						<div class="_gaps_m">
							<SearchMarker>
								<MkSwitch v-model="contactFormEnabled">
									<template #label><SearchLabel>{{ i18n.ts._contactForm._settings.enable }}</SearchLabel></template>
									<template #caption>{{ i18n.ts._contactForm._settings.enableDescription }}</template>
								</MkSwitch>
							</SearchMarker>

							<SearchMarker>
								<MkInput v-model="contactFormLimit" type="number" :min="1" :max="100" :disabled="!contactFormEnabled">
									<template #label><SearchLabel>{{ i18n.ts._contactForm._settings.limit }}</SearchLabel></template>
									<template #caption>{{ i18n.ts._contactForm._settings.limitDescription }}</template>
								</MkInput>
							</SearchMarker>

							<SearchMarker>
								<MkSwitch v-model="contactFormRequireAuth" :disabled="!contactFormEnabled">
									<template #label><SearchLabel>{{ i18n.ts._contactForm._settings.requireAuth }}</SearchLabel></template>
									<template #caption>{{ i18n.ts._contactForm._settings.requireAuthDescription }}</template>
								</MkSwitch>
							</SearchMarker>

							<SearchMarker>
								<MkInput v-model="contactFormContentMaxLength" type="number" :min="20" :max="10000" :disabled="!contactFormEnabled">
									<template #label><SearchLabel>{{ i18n.ts._contactForm._settings.contentMaxLength }}</SearchLabel></template>
									<template #caption>{{ i18n.ts._contactForm._settings.contentMaxLengthDescription }}</template>
								</MkInput>
							</SearchMarker>
						</div>
					</MkFolder>
				</SearchMarker>

				<SearchMarker v-slot="slotProps">
					<MkFolder :defaultOpen="slotProps.isParentOfTarget">
						<template #label><SearchLabel>{{ i18n.ts._juice.splashSettingsTitle }}</SearchLabel></template>

						<div class="_gaps_m">
							<SearchMarker>
								<MkTextarea v-model="customSplashTextInput">
									<template #label><SearchLabel>{{ i18n.ts._juice.customSplashText }}</SearchLabel></template>
									<template #caption>{{ i18n.ts._juice.customSplashTextDescription }} {{ i18n.tsx._juice.customSplashTextLineCountCaption({ current: customSplashTextLines.length, max: CUSTOM_SPLASH_TEXT_MAX_ITEMS }) }}</template>
								</MkTextarea>
								<div v-if="customSplashTextTooManyLines" :class="$style.fieldError">
									<i class="ti ti-exclamation-triangle" style="margin-right: 4px;"></i>
									{{ i18n.ts._juice.customSplashTextTooManyLines }}
								</div>
								<div v-if="customSplashTextTooLongLineCount > 0" :class="$style.fieldError">
									<i class="ti ti-exclamation-triangle" style="margin-right: 4px;"></i>
									{{ i18n.tsx._juice.customSplashTextLineTooLong({ n: customSplashTextTooLongLineCount }) }}
								</div>
							</SearchMarker>
						</div>
					</MkFolder>
				</SearchMarker>

				<SearchMarker v-slot="slotProps">
					<MkFolder :defaultOpen="slotProps.isParentOfTarget">
						<template #label><SearchLabel>{{ i18n.ts._juice.customHeadTagsTitle }}</SearchLabel></template>

						<div class="_gaps_m">
							<SearchMarker>
								<MkTextarea v-model="customHeadTags" code>
									<template #label><SearchLabel>{{ i18n.ts._juice.customHeadTags }}</SearchLabel></template>
									<template #caption>{{ i18n.ts._juice.customHeadTagsDescription }}</template>
								</MkTextarea>
								<div v-if="customHeadTagsTooLong" :class="$style.fieldError">
									<i class="ti ti-exclamation-triangle" style="margin-right: 4px;"></i>
									{{ i18n.tsx._juice.customHeadTagsTooLong({ max: CUSTOM_HEAD_TAGS_MAX_LENGTH }) }}
								</div>
							</SearchMarker>
						</div>
					</MkFolder>
				</SearchMarker>

				<SearchMarker v-slot="slotProps">
					<MkFolder :defaultOpen="slotProps.isParentOfTarget">
						<template #label><SearchLabel>{{ i18n.ts._juice.channelFederationSettingsTitle }}</SearchLabel></template>

						<div class="_gaps_m">
							<SearchMarker>
								<MkInput v-model="channelFederationTagPrefix" :spellcheck="false">
									<template #label><SearchLabel>{{ i18n.ts._juice.channelFederationTagPrefix }}</SearchLabel></template>
									<template #prefix>#</template>
									<template #caption>{{ i18n.ts._juice.channelFederationTagPrefixDescription }}</template>
								</MkInput>
								<div v-if="!channelFederationTagPrefixValid" :class="$style.fieldError">
									<i class="ti ti-exclamation-triangle" style="margin-right: 4px;"></i>
									{{ i18n.ts._juice.channelFederationTagInvalid }}
								</div>
							</SearchMarker>
						</div>
					</MkFolder>
				</SearchMarker>

				<MkButton primary :disabled="customSplashTextTooManyLines || customSplashTextTooLongLineCount > 0 || followApprovalDefaultInvalid || customHeadTagsTooLong || !channelFederationTagPrefixValid" @click="save">{{ i18n.ts.save }}</MkButton>
			</div>
		</SearchMarker>
	</div>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { ref, computed } from 'vue';
import { langs, apiUrl } from '@@/js/config.js';
import MkFolder from '@/components/MkFolder.vue';
import MkInfo from '@/components/MkInfo.vue';
import MkSwitch from '@/components/MkSwitch.vue';
import MkInput from '@/components/MkInput.vue';
import MkTextarea from '@/components/MkTextarea.vue';
import MkSelect from '@/components/MkSelect.vue';
import MkButton from '@/components/MkButton.vue';
import * as os from '@/os.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { isValidChannelFederationTagPrefix } from '@/utility/juice-channel-federation-tag.js';
import { juicePublicSettingsCache } from '@/cache.js';
import { FOLLOW_APPROVAL_MAX_SECONDS, FOLLOW_APPROVAL_UNIT_SECONDS, followApprovalPeriodFromSeconds, followApprovalPeriodToSeconds } from '@/utility/follow-approval.js';
import type { FollowApprovalPeriodUnit } from '@/utility/follow-approval.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';

const settings = await misskeyApi('admin/juice/settings');

const approvalRequiredForSignup = ref(settings.approvalRequiredForSignup);
const signupReasonRequired = ref(settings.signupReasonRequired);
const signupReasonMaxLength = ref(settings.signupReasonMaxLength);
const invitationRegistrationEnabled = ref(settings.invitationRegistrationEnabled);
const exploreOtherServersEnabled = ref(settings.exploreOtherServersEnabled);
const defaultEmailLang = ref(settings.defaultEmailLang);
const emojiRequestEnabled = ref(settings.emojiRequestEnabled);
const emojiRequestRequireCategory = ref(settings.emojiRequestRequireCategory);
const emojiRequestRequireTags = ref(settings.emojiRequestRequireTags);
const emojiRequestRequireLicense = ref(settings.emojiRequestRequireLicense);
const avatarDecorationRequestEnabled = ref(settings.avatarDecorationRequestEnabled);
const avatarDecorationRequestRequireCategory = ref(settings.avatarDecorationRequestRequireCategory);
const avatarDecorationRequestRequireDescription = ref(settings.avatarDecorationRequestRequireDescription);
const remoteAvatarDecorationsEnabled = ref(settings.remoteAvatarDecorationsEnabled);
const rankingAggregationPeriodHours = ref(settings.rankingAggregationPeriodHours);
const rankingDisplayCount = ref(settings.rankingDisplayCount);
const relayTimelineEnabled = ref(settings.relayTimelineEnabled);
const mediaTimelineEnabled = ref(settings.mediaTimelineEnabled);
const midiPlayerMaxSizeKb = ref(settings.midiPlayerMaxSize / 1024);
const midiPlayerMaxSize = computed(() => Math.round(midiPlayerMaxSizeKb.value * 1024));
const latexEnabled = ref(settings.latexEnabled);
const drawRoomEnabled = ref(settings.drawRoomEnabled);
const drawRoomMaxRoomMegabytes = ref(settings.drawRoomMaxRoomMegabytes);
const reactionPiggybackOnRemoteEnabled = ref(settings.reactionPiggybackOnRemoteEnabled);
const contactFormEnabled = ref(settings.contactFormEnabled);
const contactFormLimit = ref(settings.contactFormLimit);
const contactFormRequireAuth = ref(settings.contactFormRequireAuth);
const contactFormContentMaxLength = ref(settings.contactFormContentMaxLength);
// JUICE: 運営の承認が要るインポートの種類
const IMPORT_APPROVAL_TYPES = ['following', 'muting', 'blocking', 'userLists', 'antennas'] as const;
const importApprovalRequiredTypes = ref<(typeof IMPORT_APPROVAL_TYPES)[number][]>([...settings.importApprovalRequiredTypes]);

function setImportApprovalRequired(type: (typeof IMPORT_APPROVAL_TYPES)[number], required: boolean) {
	const others = importApprovalRequiredTypes.value.filter(t => t !== type);
	importApprovalRequiredTypes.value = required ? [...others, type] : others;
}

// JUICE: 「新しいアカウントからのフォローを承認制にする」の既定値。設定の「プライバシー」と同じ形(無効・期間を指定する)で編集する
type FollowApprovalDefaultSetting = {
	key: 'followApprovalDefaultLocalSeconds' | 'followApprovalDefaultRemoteSeconds';
	mode: 'disabled' | 'custom';
	amount: number | null;
	unit: FollowApprovalPeriodUnit;
	label: string;
	caption: string;
};
const followApprovalDefaults = ref<FollowApprovalDefaultSetting[]>([
	{
		key: 'followApprovalDefaultLocalSeconds',
		mode: settings.followApprovalDefaultLocalSeconds === 0 ? 'disabled' : 'custom',
		...followApprovalPeriodFromSeconds(settings.followApprovalDefaultLocalSeconds || 86400),
		label: i18n.ts._followApproval.local,
		caption: i18n.ts._followApproval.localDescription,
	},
	{
		key: 'followApprovalDefaultRemoteSeconds',
		mode: settings.followApprovalDefaultRemoteSeconds === 0 ? 'disabled' : 'custom',
		...followApprovalPeriodFromSeconds(settings.followApprovalDefaultRemoteSeconds || 86400),
		label: i18n.ts._followApproval.remote,
		caption: i18n.ts._followApproval.remoteDescription,
	},
]);
const followApprovalDefaultModes = [
	{ label: i18n.ts.disabled, value: 'disabled' },
	{ label: i18n.ts._followApproval.custom, value: 'custom' },
];
const followApprovalDefaultUnits = [
	{ label: i18n.ts._time.hour, value: 'hour' },
	{ label: i18n.ts._time.day, value: 'day' },
];

function followApprovalDefaultSeconds(key: FollowApprovalDefaultSetting['key']): number | null {
	const setting = followApprovalDefaults.value.find(x => x.key === key)!;
	return setting.mode === 'disabled' ? 0 : followApprovalPeriodToSeconds(setting.amount, setting.unit);
}

const followApprovalDefaultInvalid = computed(() => followApprovalDefaults.value.some(x => followApprovalDefaultSeconds(x.key) == null));
// JUICE: 配列を1行1件のテキストエリアとして編集する(空行は無視する)。
// 上限(行数・1行あたりの文字数)はadmin/juice/update-settingsのparamDefと合わせている
const customSplashTextInput = ref(settings.customSplashText.join('\n'));
const CUSTOM_SPLASH_TEXT_MAX_ITEMS = 20;
const CUSTOM_SPLASH_TEXT_MAX_LENGTH = 256;
// JUICE: 各ページの<head>に足すタグ(<meta>・<link>だけ反映される。上限はadmin/juice/update-settingsのparamDefと合わせている)
const customHeadTags = ref(settings.customHeadTags);
const CUSTOM_HEAD_TAGS_MAX_LENGTH = 8192;
// サーバー側の文字数(maxLength)と同じく、絵文字などもコードポイントで1文字と数える
const customHeadTagsTooLong = computed(() => [...customHeadTags.value].length > CUSTOM_HEAD_TAGS_MAX_LENGTH);
// JUICE: チャンネルの連合用のハッシュタグの前に付ける文字(英数字と_だけ、空でもよい)
const channelFederationTagPrefix = ref(settings.channelFederationTagPrefix);
const channelFederationTagPrefixValid = computed(() => isValidChannelFederationTagPrefix(channelFederationTagPrefix.value));
const customSplashTextLines = computed(() => customSplashTextInput.value.split('\n').map(x => x.trim()).filter(x => x.length > 0));
const customSplashTextTooManyLines = computed(() => customSplashTextLines.value.length > CUSTOM_SPLASH_TEXT_MAX_ITEMS);
const customSplashTextTooLongLineCount = computed(() => customSplashTextLines.value.filter(x => x.length > CUSTOM_SPLASH_TEXT_MAX_LENGTH).length);
const blockEmailDotAliasRegistration = ref(settings.blockEmailDotAliasRegistration);
const blockEmailPlusAliasRegistration = ref(settings.blockEmailPlusAliasRegistration);
const disposableEmailBlocklistEnabled = ref(settings.disposableEmailBlocklistEnabled);
// 許可するドメインは、1行に1つで入れる(空白・カンマで区切って並べてもよい)。上限(件数・長さ)はadmin/juice/update-settingsのparamDefと合わせる
const disposableEmailAllowDomainsInput = ref(settings.disposableEmailAllowDomains.join('\n'));
const disposableEmailAllowDomainsLines = computed(() => disposableEmailAllowDomainsInput.value.split(/[\s,]+/).filter(x => x.length > 0 && x.length <= 253).slice(0, 1000));
// 一覧の状態(件数と取得した日時)。保存した後に読み直す
const disposableEmailBlocklistStatus = ref({ count: settings.disposableEmailBlocklistCount, fetchedAt: settings.disposableEmailBlocklistFetchedAt });
const aiGeneratedFallbackCwEnabled = ref(settings.aiGeneratedFallbackCwEnabled);
const novelFallbackCwEnabled = ref(settings.novelFallbackCwEnabled);

// JUICE: 連携ログイン(Discord/Google/GitHub/GitLab/Microsoft)。プロバイダとも設定項目の形が同じなので、
// providerごとの入力refをまとめたオブジェクトとして管理する
const oauthProviders = ['discord', 'google', 'github', 'gitlab', 'microsoft'] as const;
type OauthProvider = typeof oauthProviders[number];
const oauthProviderLabels: Record<OauthProvider, string> = {
	discord: 'Discord',
	google: 'Google',
	github: 'GitHub',
	gitlab: 'GitLab',
	microsoft: 'Microsoft',
};
const oauthProviderIcons: Record<OauthProvider, string> = {
	discord: 'ti ti-brand-discord',
	google: 'ti ti-brand-google',
	github: 'ti ti-brand-github',
	gitlab: 'ti ti-brand-gitlab',
	microsoft: 'ti ti-brand-windows',
};

function oauthProviderLabel(provider: OauthProvider): string {
	return oauthProviderLabels[provider];
}

function oauthProviderIcon(provider: OauthProvider): string {
	return oauthProviderIcons[provider];
}

// JUICE: 各プロバイダの開発者サイトでOAuthアプリを作る際に必要なscope・手順は文章の構造ごと違うため、
// (provider名を埋め込むだけの)i18n.tsxではなくプロバイダごとに個別のi18nキーを用意する
function oauthProviderScopeInfo(provider: OauthProvider): string {
	switch (provider) {
		case 'discord': return i18n.ts._juice.oauthScopeInfoDiscord;
		case 'google': return i18n.ts._juice.oauthScopeInfoGoogle;
		case 'github': return i18n.ts._juice.oauthScopeInfoGithub;
		case 'gitlab': return i18n.ts._juice.oauthScopeInfoGitlab;
		case 'microsoft': return i18n.ts._juice.oauthScopeInfoMicrosoft;
	}
}

const oauthSettings = {
	discord: {
		enabled: ref(settings.discordOauthEnabled),
		clientId: ref(settings.discordOauthClientId ?? ''),
		clientSecret: ref(settings.discordOauthClientSecret ?? ''),
	},
	google: {
		enabled: ref(settings.googleOauthEnabled),
		clientId: ref(settings.googleOauthClientId ?? ''),
		clientSecret: ref(settings.googleOauthClientSecret ?? ''),
	},
	github: {
		enabled: ref(settings.githubOauthEnabled),
		clientId: ref(settings.githubOauthClientId ?? ''),
		clientSecret: ref(settings.githubOauthClientSecret ?? ''),
	},
	gitlab: {
		enabled: ref(settings.gitlabOauthEnabled),
		clientId: ref(settings.gitlabOauthClientId ?? ''),
		clientSecret: ref(settings.gitlabOauthClientSecret ?? ''),
	},
	microsoft: {
		enabled: ref(settings.microsoftOauthEnabled),
		clientId: ref(settings.microsoftOauthClientId ?? ''),
		clientSecret: ref(settings.microsoftOauthClientSecret ?? ''),
	},
};
// JUICE: プロバイダ共通のコールバックURL(プロバイダとも同じ2つを各サービスのOAuthアプリに
// 登録してもらう必要があるため、管理画面にそのまま表示して手作業でのタイプミスを防ぐ)
const oauthRedirectUris = {
	link: `${apiUrl}/oauth-login/link-callback`,
	signin: `${apiUrl}/oauth-login/signin-callback`,
};

function save() {
	os.apiWithDialog('admin/juice/update-settings', {
		approvalRequiredForSignup: approvalRequiredForSignup.value,
		signupReasonRequired: signupReasonRequired.value,
		signupReasonMaxLength: signupReasonMaxLength.value,
		invitationRegistrationEnabled: invitationRegistrationEnabled.value,
		exploreOtherServersEnabled: exploreOtherServersEnabled.value,
		defaultEmailLang: defaultEmailLang.value,
		emojiRequestEnabled: emojiRequestEnabled.value,
		emojiRequestRequireCategory: emojiRequestRequireCategory.value,
		emojiRequestRequireTags: emojiRequestRequireTags.value,
		emojiRequestRequireLicense: emojiRequestRequireLicense.value,
		avatarDecorationRequestEnabled: avatarDecorationRequestEnabled.value,
		avatarDecorationRequestRequireCategory: avatarDecorationRequestRequireCategory.value,
		avatarDecorationRequestRequireDescription: avatarDecorationRequestRequireDescription.value,
		remoteAvatarDecorationsEnabled: remoteAvatarDecorationsEnabled.value,
		rankingAggregationPeriodHours: rankingAggregationPeriodHours.value,
		rankingDisplayCount: rankingDisplayCount.value,
		relayTimelineEnabled: relayTimelineEnabled.value,
		mediaTimelineEnabled: mediaTimelineEnabled.value,
		midiPlayerMaxSize: midiPlayerMaxSize.value,
		latexEnabled: latexEnabled.value,
		drawRoomEnabled: drawRoomEnabled.value,
		drawRoomMaxRoomMegabytes: Math.min(512, Math.max(16, Math.floor(Number(drawRoomMaxRoomMegabytes.value) || 256))),
		reactionPiggybackOnRemoteEnabled: reactionPiggybackOnRemoteEnabled.value,
		contactFormEnabled: contactFormEnabled.value,
		contactFormLimit: contactFormLimit.value,
		contactFormRequireAuth: contactFormRequireAuth.value,
		contactFormContentMaxLength: contactFormContentMaxLength.value,
		customSplashText: customSplashTextLines.value,
		customHeadTags: customHeadTags.value,
		channelFederationTagPrefix: channelFederationTagPrefix.value,
		importApprovalRequiredTypes: importApprovalRequiredTypes.value,
		followApprovalDefaultLocalSeconds: followApprovalDefaultSeconds('followApprovalDefaultLocalSeconds') ?? undefined,
		followApprovalDefaultRemoteSeconds: followApprovalDefaultSeconds('followApprovalDefaultRemoteSeconds') ?? undefined,
		blockEmailDotAliasRegistration: blockEmailDotAliasRegistration.value,
		blockEmailPlusAliasRegistration: blockEmailPlusAliasRegistration.value,
		disposableEmailBlocklistEnabled: disposableEmailBlocklistEnabled.value,
		disposableEmailAllowDomains: disposableEmailAllowDomainsLines.value,
		aiGeneratedFallbackCwEnabled: aiGeneratedFallbackCwEnabled.value,
		novelFallbackCwEnabled: novelFallbackCwEnabled.value,
		discordOauthEnabled: oauthSettings.discord.enabled.value,
		discordOauthClientId: oauthSettings.discord.clientId.value || null,
		discordOauthClientSecret: oauthSettings.discord.clientSecret.value || null,
		googleOauthEnabled: oauthSettings.google.enabled.value,
		googleOauthClientId: oauthSettings.google.clientId.value || null,
		googleOauthClientSecret: oauthSettings.google.clientSecret.value || null,
		githubOauthEnabled: oauthSettings.github.enabled.value,
		githubOauthClientId: oauthSettings.github.clientId.value || null,
		githubOauthClientSecret: oauthSettings.github.clientSecret.value || null,
		gitlabOauthEnabled: oauthSettings.gitlab.enabled.value,
		gitlabOauthClientId: oauthSettings.gitlab.clientId.value || null,
		gitlabOauthClientSecret: oauthSettings.gitlab.clientSecret.value || null,
		microsoftOauthEnabled: oauthSettings.microsoft.enabled.value,
		microsoftOauthClientId: oauthSettings.microsoft.clientId.value || null,
		microsoftOauthClientSecret: oauthSettings.microsoft.clientSecret.value || null,
	}).then(async () => {
		// JUICE: このブラウザの公開設定の覚えを捨てる(チャンネルの連合用のハッシュタグの前に付ける文字・フォローの承認制の既定値などを、すぐ反映する)
		juicePublicSettingsCache.delete();
		// JUICE: 保存した後の値を読み直す(許可するドメインは、サーバーが形の正しいものだけにそろえて保存する。
		// 入れたものが保存されなかったときに気付けるよう、欄にも反映する)
		const saved = await misskeyApi('admin/juice/settings');
		disposableEmailAllowDomainsInput.value = saved.disposableEmailAllowDomains.join('\n');
		disposableEmailBlocklistStatus.value = { count: saved.disposableEmailBlocklistCount, fetchedAt: saved.disposableEmailBlocklistFetchedAt };
	}).catch(() => {});
}

const headerActions = computed(() => []);

const headerTabs = computed(() => []);

definePage(() => ({
	title: i18n.ts.juice,
	icon: 'ti ti-droplet',
}));
</script>

<style lang="scss" module>
.fieldError {
	margin-top: 8px;
	color: var(--MI_THEME-error);
	font-size: 0.9em;
}

.redirectUri {
	margin-top: 8px;
	padding: 8px;
	border-radius: var(--MI-radius);
	background: color-mix(in srgb, var(--MI_THEME-fg), transparent 92%);
	word-break: break-all;
}
</style>
