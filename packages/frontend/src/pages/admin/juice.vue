<!--
SPDX-FileCopyrightText: syuilo and misskey-project
SPDX-License-Identifier: AGPL-3.0-only
-->

<template>
<PageWithHeader :actions="headerActions" :tabs="headerTabs">
	<div class="_spacer" style="--MI_SPACER-w: 700px; --MI_SPACER-min: 16px; --MI_SPACER-max: 32px;">
		<!--
			JUICE: 設定は目的ごとの見出しに分けて並べる。それぞれのフォルダーは、閉じたままでも
			アイコン・今の状態(保存済みの値)・「変更あり」・入力の誤りが見えるようにしている。
			検索インデックス(lib/vite-plugin-create-search-index.ts)はテンプレートを静的に読むので、次の2つを守る:
			- SearchMarker・SearchLabel・SearchTextには i18n.ts.xxx か固定の文字だけを書く
			  (v-forの変数や i18n.tsx を入れると、このファイルの検索インデックスが丸ごと空になる)
			- SearchMarkerの開始タグと最初の子要素の間にコメントを書かない
			  (本番ビルドではコメントが構文木に残らず、タグの終わりの位置を取り違えてビルドが失敗する。開発サーバーでは起きない)
		-->
		<SearchMarker path="/admin/juice" :label="i18n.ts.juice" :keywords="['juice']" icon="ti ti-droplet">
			<div class="_gaps_m">
				<!-- 登録とログイン -->
				<SearchMarker :keywords="['signup', 'registration', 'login']">
					<FormSection first>
						<template #label><SearchLabel>{{ i18n.ts._juice.adminGroupRegistration }}</SearchLabel></template>

						<div class="_gaps_s">
							<SearchMarker v-slot="slotProps" :keywords="['signup', 'registration', 'approval', 'reason']">
								<MkFolder :defaultOpen="slotProps.isParentOfTarget">
									<template #icon><SearchIcon><i class="ti ti-user-check"></i></SearchIcon></template>
									<template #label><SearchLabel>{{ i18n.ts._juice.approvalSignup }}</SearchLabel><span v-if="folderModified.approvalSignup" class="_modified">{{ i18n.ts.modified }}</span></template>
									<template #suffix>
										<i v-if="folderInvalid.approvalSignup" class="ti ti-alert-triangle" :class="$style.invalidMark" role="img" :aria-label="i18n.ts.invalidValue" :title="i18n.ts.invalidValue"></i>
										{{ onOff(form.savedState.approvalRequiredForSignup) }}
									</template>

									<div class="_gaps_m">
										<SearchMarker :keywords="['signup', 'approval', 'required']">
											<MkSwitch v-model="form.state.approvalRequiredForSignup">
												<template #label><SearchLabel>{{ i18n.ts._juice.approvalRequiredForSignup }}</SearchLabel><span v-if="form.modifiedStates.approvalRequiredForSignup" class="_modified">{{ i18n.ts.modified }}</span></template>
											</MkSwitch>
										</SearchMarker>

										<SearchMarker :keywords="['signup', 'reason', 'required']">
											<MkSwitch v-model="form.state.signupReasonRequired" :disabled="!form.state.approvalRequiredForSignup">
												<template #label><SearchLabel>{{ i18n.ts._juice.signupReasonRequired }}</SearchLabel><span v-if="form.modifiedStates.signupReasonRequired" class="_modified">{{ i18n.ts.modified }}</span></template>
											</MkSwitch>
										</SearchMarker>

										<SearchMarker :keywords="['signup', 'reason', 'length']">
											<MkInput v-model="form.state.signupReasonMaxLength" type="number" :min="NUMBER_RANGES.signupReasonMaxLength.min" :disabled="!form.state.approvalRequiredForSignup">
												<template #label><SearchLabel>{{ i18n.ts._juice.signupReasonMaxLength }}</SearchLabel><span v-if="form.modifiedStates.signupReasonMaxLength" class="_modified">{{ i18n.ts.modified }}</span></template>
											</MkInput>
											<div v-if="numberErrors.signupReasonMaxLength != null" :class="$style.fieldError" role="alert">
												<i class="ti ti-alert-triangle" style="margin-right: 4px;"></i>
												{{ numberErrors.signupReasonMaxLength }}
											</div>
										</SearchMarker>

										<FormLink to="/admin/juice-approvals">
											<template #icon><i class="ti ti-user-question"></i></template>
											{{ i18n.ts._juiceApprovals.title }}
										</FormLink>
									</div>
								</MkFolder>
							</SearchMarker>

							<SearchMarker v-slot="slotProps" :keywords="['invitation', 'invite', 'code', 'signup', 'entrance']">
								<MkFolder :defaultOpen="slotProps.isParentOfTarget">
									<template #icon><SearchIcon><i class="ti ti-ticket"></i></SearchIcon></template>
									<template #label><SearchLabel>{{ i18n.ts._juice.invitationRegistrationEntrance }}</SearchLabel><span v-if="folderModified.invitationEntrance" class="_modified">{{ i18n.ts.modified }}</span></template>
									<template #suffix>{{ onOff(form.savedState.invitationRegistrationEnabled) }}</template>

									<div class="_gaps_m">
										<SearchMarker :keywords="['invitation', 'invite', 'code', 'button']">
											<MkSwitch v-model="form.state.invitationRegistrationEnabled">
												<template #label><SearchLabel>{{ i18n.ts._juice.invitationRegistrationEnabled }}</SearchLabel><span v-if="form.modifiedStates.invitationRegistrationEnabled" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #caption><SearchText>{{ i18n.ts._juice.invitationRegistrationEnabledCaption }}</SearchText></template>
											</MkSwitch>
										</SearchMarker>

										<FormLink to="/admin/invites">
											<template #icon><i class="ti ti-user-plus"></i></template>
											{{ i18n.ts.invite }}
										</FormLink>
									</div>
								</MkFolder>
							</SearchMarker>

							<SearchMarker v-slot="slotProps" :keywords="['explore', 'other', 'servers', 'welcome', 'button']">
								<MkFolder :defaultOpen="slotProps.isParentOfTarget">
									<template #icon><SearchIcon><i class="ti ti-compass"></i></SearchIcon></template>
									<template #label><SearchLabel>{{ i18n.ts._juice.exploreOtherServers }}</SearchLabel><span v-if="folderModified.exploreOtherServers" class="_modified">{{ i18n.ts.modified }}</span></template>
									<template #suffix>{{ onOff(form.savedState.exploreOtherServersEnabled) }}</template>

									<div class="_gaps_m">
										<SearchMarker :keywords="['explore', 'other', 'servers', 'welcome', 'button']">
											<MkSwitch v-model="form.state.exploreOtherServersEnabled">
												<template #label><SearchLabel>{{ i18n.ts._juice.exploreOtherServersEnabled }}</SearchLabel><span v-if="form.modifiedStates.exploreOtherServersEnabled" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #caption><SearchText>{{ i18n.ts._juice.exploreOtherServersEnabledCaption }}</SearchText></template>
											</MkSwitch>
										</SearchMarker>
									</div>
								</MkFolder>
							</SearchMarker>

							<!-- JUICE: 連携ログイン。プロバイダごとの欄はv-forで出すので、SearchMarkerを付けない(プロバイダ名はこのフォルダーのkeywordsで探せるようにする) -->
							<SearchMarker v-slot="slotProps" :keywords="['oauth', 'sso', 'login', 'signin', 'discord', 'google', 'github', 'gitlab', 'microsoft']">
								<MkFolder :defaultOpen="slotProps.isParentOfTarget">
									<template #icon><SearchIcon><i class="ti ti-brand-oauth"></i></SearchIcon></template>
									<template #label><SearchLabel>{{ i18n.ts._juice.oauthLogin }}</SearchLabel><span v-if="folderModified.oauthLogin" class="_modified">{{ i18n.ts.modified }}</span></template>
									<template #suffix>
										<span v-if="enabledOauthProviders.length > 0" :class="$style.suffixIcons">
											<i v-for="provider in enabledOauthProviders" :key="provider" :class="oauthProviderIcons[provider]" role="img" :aria-label="oauthProviderLabels[provider]" :title="oauthProviderLabels[provider]"></i>
										</span>
										<template v-else>{{ i18n.ts.disabled }}</template>
									</template>

									<div class="_gaps_m">
										<div><SearchText>{{ i18n.ts._juice.oauthLoginCaption }}</SearchText></div>

										<MkInfo>
											{{ i18n.ts._juice.oauthLoginRedirectUriInfo }}
											<div class="_monospace" :class="$style.redirectUri">{{ oauthRedirectUris.link }}</div>
											<div class="_monospace" :class="$style.redirectUri">{{ oauthRedirectUris.signin }}</div>
										</MkInfo>

										<MkFolder v-for="provider in oauthProviders" :key="provider">
											<template #icon><i :class="oauthProviderIcons[provider]"></i></template>
											<template #label>{{ oauthProviderLabels[provider] }}<span v-if="oauthProviderModified[provider]" class="_modified">{{ i18n.ts.modified }}</span></template>
											<template #suffix>{{ onOff(form.savedState[oauthKey(provider, 'Enabled')]) }}</template>

											<div class="_gaps_m">
												<MkInfo>{{ oauthProviderScopeInfo(provider) }}</MkInfo>
												<MkSwitch v-model="form.state[oauthKey(provider, 'Enabled')]">
													<template #label>{{ i18n.tsx._juice.oauthLoginProviderEnabled({ provider: oauthProviderLabels[provider] }) }}<span v-if="form.modifiedStates[oauthKey(provider, 'Enabled')]" class="_modified">{{ i18n.ts.modified }}</span></template>
												</MkSwitch>
												<MkInput v-model="form.state[oauthKey(provider, 'ClientId')]" :disabled="!form.state[oauthKey(provider, 'Enabled')]">
													<template #prefix><i class="ti ti-key"></i></template>
													<template #label>{{ i18n.ts._juice.oauthClientId }}<span v-if="form.modifiedStates[oauthKey(provider, 'ClientId')]" class="_modified">{{ i18n.ts.modified }}</span></template>
												</MkInput>
												<MkInput v-model="form.state[oauthKey(provider, 'ClientSecret')]" :disabled="!form.state[oauthKey(provider, 'Enabled')]">
													<template #prefix><i class="ti ti-key"></i></template>
													<template #label>{{ i18n.ts._juice.oauthClientSecret }}<span v-if="form.modifiedStates[oauthKey(provider, 'ClientSecret')]" class="_modified">{{ i18n.ts.modified }}</span></template>
												</MkInput>
											</div>
										</MkFolder>
									</div>
								</MkFolder>
							</SearchMarker>
						</div>
					</FormSection>
				</SearchMarker>

				<!-- スパム・不正利用の対策 -->
				<SearchMarker :keywords="['spam', 'abuse', 'protection', 'restriction']">
					<FormSection>
						<template #label><SearchLabel>{{ i18n.ts._juice.adminGroupAntiAbuse }}</SearchLabel></template>

						<div class="_gaps_s">
							<SearchMarker v-slot="slotProps" :keywords="['email', 'address', 'alias', 'disposable', 'restriction', 'block']">
								<MkFolder :defaultOpen="slotProps.isParentOfTarget">
									<template #icon><SearchIcon><i class="ti ti-mail-off"></i></SearchIcon></template>
									<template #label><SearchLabel>{{ i18n.ts._juice.emailAddressRestrictions }}</SearchLabel><span v-if="folderModified.emailRestrictions" class="_modified">{{ i18n.ts.modified }}</span></template>
									<template #suffix>{{ onOff(form.savedState.blockEmailDotAliasRegistration || form.savedState.blockEmailPlusAliasRegistration || form.savedState.disposableEmailBlocklistEnabled) }}</template>

									<div class="_gaps_m">
										<SearchMarker :keywords="['email', 'gmail', 'dot', 'alias']">
											<MkSwitch v-model="form.state.blockEmailDotAliasRegistration">
												<template #label><SearchLabel>{{ i18n.ts._juice.blockEmailDotAliasRegistration }}</SearchLabel><span v-if="form.modifiedStates.blockEmailDotAliasRegistration" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #caption><SearchText>{{ i18n.ts._juice.blockEmailDotAliasRegistrationCaption }}</SearchText></template>
											</MkSwitch>
										</SearchMarker>

										<SearchMarker :keywords="['email', 'plus', 'alias', 'tag']">
											<MkSwitch v-model="form.state.blockEmailPlusAliasRegistration">
												<template #label><SearchLabel>{{ i18n.ts._juice.blockEmailPlusAliasRegistration }}</SearchLabel><span v-if="form.modifiedStates.blockEmailPlusAliasRegistration" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #caption><SearchText>{{ i18n.ts._juice.blockEmailPlusAliasRegistrationCaption }}</SearchText></template>
											</MkSwitch>
										</SearchMarker>

										<!-- JUICE: 使い捨てメールアドレスのドメインの一覧(disposable-email-domains)で断る -->
										<SearchMarker :keywords="['email', 'disposable', 'temporary', 'blocklist']">
											<MkSwitch v-model="form.state.disposableEmailBlocklistEnabled">
												<template #label><SearchLabel>{{ i18n.ts._juice.disposableEmailBlocklistEnabled }}</SearchLabel><span v-if="form.modifiedStates.disposableEmailBlocklistEnabled" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #caption>
													<SearchText>{{ i18n.ts._juice.disposableEmailBlocklistEnabledCaption }}</SearchText>
													<a href="https://github.com/disposable-email-domains/disposable-email-domains" target="_blank" rel="noopener" class="_link">disposable-email-domains</a>
													<br>
													<template v-if="disposableEmailBlocklistStatus.fetchedAt != null">{{ i18n.tsx._juice.disposableEmailBlocklistStatus({ n: disposableEmailBlocklistStatus.count }) }} <MkTime :time="disposableEmailBlocklistStatus.fetchedAt" mode="detail"/></template>
													<template v-else>{{ i18n.ts._juice.disposableEmailBlocklistNotFetched }}</template>
												</template>
											</MkSwitch>
										</SearchMarker>

										<SearchMarker :keywords="['email', 'disposable', 'allow', 'domain']">
											<MkTextarea v-model="form.state.disposableEmailAllowDomains">
												<template #label><SearchLabel>{{ i18n.ts._juice.disposableEmailAllowDomains }}</SearchLabel><span v-if="form.modifiedStates.disposableEmailAllowDomains" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #caption><SearchText>{{ i18n.ts._juice.disposableEmailAllowDomainsCaption }}</SearchText></template>
											</MkTextarea>
										</SearchMarker>
									</div>
								</MkFolder>
							</SearchMarker>

							<SearchMarker v-slot="slotProps" :keywords="['follow', 'approval', 'request', 'new', 'account', 'default']">
								<MkFolder :defaultOpen="slotProps.isParentOfTarget">
									<template #icon><SearchIcon><i class="ti ti-user-shield"></i></SearchIcon></template>
									<template #label><SearchLabel>{{ i18n.ts._juice.followApprovalDefault }}</SearchLabel><span v-if="folderModified.followApprovalDefault" class="_modified">{{ i18n.ts.modified }}</span></template>
									<template #suffix>
										<i v-if="folderInvalid.followApprovalDefault" class="ti ti-alert-triangle" :class="$style.invalidMark" role="img" :aria-label="i18n.ts.invalidValue" :title="i18n.ts.invalidValue"></i>
										{{ onOff(form.savedState.followApprovalDefaultLocal.mode === 'custom' || form.savedState.followApprovalDefaultRemote.mode === 'custom') }}
									</template>

									<div class="_gaps_m">
										<div><SearchText>{{ i18n.ts._juice.followApprovalDefaultDescription }}</SearchText></div>
										<!-- JUICE: v-forの中ではSearchMarker・SearchLabelを使わない(検索インデックスの作成は式を静的に評価するため、row.labelを読めない) -->
										<div v-for="row in followApprovalRows" :key="row.key" class="_gaps_s">
											<MkSelect :modelValue="form.state[row.key].mode" :items="followApprovalDefaultModes" @update:modelValue="v => setFollowApprovalDefaultMode(row.key, v)">
												<template #label>{{ row.label }}<span v-if="form.modifiedStates[row.key]" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #caption>{{ row.caption }}</template>
											</MkSelect>
											<MkInput v-if="form.state[row.key].mode === 'custom'" v-model="form.state[row.key].amount" type="number" :min="1 / FOLLOW_APPROVAL_UNIT_SECONDS[form.state[row.key].unit]" :max="FOLLOW_APPROVAL_MAX_SECONDS / FOLLOW_APPROVAL_UNIT_SECONDS[form.state[row.key].unit]" step="any">
												<template #label>{{ i18n.ts._followApproval.period }}</template>
												<template #suffix>{{ form.state[row.key].unit === 'day' ? i18n.ts._time.day : i18n.ts._time.hour }}</template>
												<template v-if="followApprovalDefaultSeconds(form.state[row.key]) == null" #caption><span role="alert">{{ i18n.ts._followApproval.invalidPeriod }}</span></template>
											</MkInput>
											<MkSelect v-if="form.state[row.key].mode === 'custom'" v-model="form.state[row.key].unit" :items="followApprovalDefaultUnits">
												<template #label>{{ i18n.ts._followApproval.unit }}</template>
											</MkSelect>
										</div>
									</div>
								</MkFolder>
							</SearchMarker>

							<!-- JUICE: 運営の承認が要るインポートの種類(設定 → アカウントのデータ)。種類ごとのスイッチはv-forで出すので、SearchMarkerを付けない -->
							<SearchMarker v-slot="slotProps" :keywords="['import', 'approval', 'following', 'muting', 'blocking', 'lists', 'antennas']">
								<MkFolder :defaultOpen="slotProps.isParentOfTarget">
									<template #icon><SearchIcon><i class="ti ti-file-import"></i></SearchIcon></template>
									<template #label><SearchLabel>{{ i18n.ts._importRequest.settingsTitle }}</SearchLabel><span v-if="folderModified.importApproval" class="_modified">{{ i18n.ts.modified }}</span></template>
									<template #suffix>{{ onOff(form.savedState.importApprovalRequiredTypes.length > 0) }}</template>

									<div class="_gaps_m">
										<MkInfo><SearchText>{{ i18n.ts._importRequest.settingsDescription }}</SearchText></MkInfo>

										<MkSwitch v-for="type in IMPORT_APPROVAL_TYPES" :key="type" :modelValue="form.state.importApprovalRequiredTypes.includes(type)" @update:modelValue="v => setImportApprovalRequired(type, v)">
											<template #label>{{ i18n.ts._importRequest._types[type] }}<span v-if="importApprovalTypeModified(type)" class="_modified">{{ i18n.ts.modified }}</span></template>
										</MkSwitch>

										<FormLink to="/admin/import-requests">
											<template #icon><i class="ti ti-file-import"></i></template>
											{{ i18n.ts._importRequest.approvalsTitle }}
										</FormLink>
									</div>
								</MkFolder>
							</SearchMarker>
						</div>
					</FormSection>
				</SearchMarker>

				<!-- 申請とお問い合わせ -->
				<SearchMarker :keywords="['request', 'contact', 'inquiry']">
					<FormSection>
						<template #label><SearchLabel>{{ i18n.ts._juice.adminGroupRequests }}</SearchLabel></template>

						<div class="_gaps_s">
							<SearchMarker v-slot="slotProps" :keywords="['emoji', 'request', 'custom']">
								<MkFolder :defaultOpen="slotProps.isParentOfTarget">
									<template #icon><SearchIcon><i class="ti ti-mood-plus"></i></SearchIcon></template>
									<template #label><SearchLabel>{{ i18n.ts._juice.emojiRequest }}</SearchLabel><span v-if="folderModified.emojiRequest" class="_modified">{{ i18n.ts.modified }}</span></template>
									<template #suffix>{{ onOff(form.savedState.emojiRequestEnabled) }}</template>

									<div class="_gaps_m">
										<SearchMarker :keywords="['emoji', 'request', 'enable']">
											<MkSwitch v-model="form.state.emojiRequestEnabled">
												<template #label><SearchLabel>{{ i18n.ts._juice.emojiRequestEnabled }}</SearchLabel><span v-if="form.modifiedStates.emojiRequestEnabled" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #caption><SearchText>{{ i18n.ts._juice.emojiRequestEnabledCaption }}</SearchText></template>
											</MkSwitch>
										</SearchMarker>
										<!-- JUICE: 申請フォームでカテゴリ・タグ・ライセンスの入力を必須にするか(既定は任意) -->
										<SearchMarker :keywords="['emoji', 'request', 'category', 'required']">
											<MkSwitch v-model="form.state.emojiRequestRequireCategory" :disabled="!form.state.emojiRequestEnabled">
												<template #label><SearchLabel>{{ i18n.ts._juice.emojiRequestRequireCategory }}</SearchLabel><span v-if="form.modifiedStates.emojiRequestRequireCategory" class="_modified">{{ i18n.ts.modified }}</span></template>
											</MkSwitch>
										</SearchMarker>
										<SearchMarker :keywords="['emoji', 'request', 'tags', 'required']">
											<MkSwitch v-model="form.state.emojiRequestRequireTags" :disabled="!form.state.emojiRequestEnabled">
												<template #label><SearchLabel>{{ i18n.ts._juice.emojiRequestRequireTags }}</SearchLabel><span v-if="form.modifiedStates.emojiRequestRequireTags" class="_modified">{{ i18n.ts.modified }}</span></template>
											</MkSwitch>
										</SearchMarker>
										<SearchMarker :keywords="['emoji', 'request', 'license', 'required']">
											<MkSwitch v-model="form.state.emojiRequestRequireLicense" :disabled="!form.state.emojiRequestEnabled">
												<template #label><SearchLabel>{{ i18n.ts._juice.emojiRequestRequireLicense }}</SearchLabel><span v-if="form.modifiedStates.emojiRequestRequireLicense" class="_modified">{{ i18n.ts.modified }}</span></template>
											</MkSwitch>
										</SearchMarker>

										<FormLink to="/admin/emoji-requests">
											<template #icon><i class="ti ti-mood-plus"></i></template>
											{{ i18n.ts._emojiRequestApprovals.title }}
										</FormLink>
									</div>
								</MkFolder>
							</SearchMarker>

							<SearchMarker v-slot="slotProps" :keywords="['avatar', 'decoration', 'request']">
								<MkFolder :defaultOpen="slotProps.isParentOfTarget">
									<template #icon><SearchIcon><i class="ti ti-sparkles"></i></SearchIcon></template>
									<template #label><SearchLabel>{{ i18n.ts._juice.avatarDecorationRequest }}</SearchLabel><span v-if="folderModified.avatarDecorationRequest" class="_modified">{{ i18n.ts.modified }}</span></template>
									<template #suffix>{{ onOff(form.savedState.avatarDecorationRequestEnabled) }}</template>

									<div class="_gaps_m">
										<SearchMarker :keywords="['avatar', 'decoration', 'request', 'enable']">
											<MkSwitch v-model="form.state.avatarDecorationRequestEnabled">
												<template #label><SearchLabel>{{ i18n.ts._juice.avatarDecorationRequestEnabled }}</SearchLabel><span v-if="form.modifiedStates.avatarDecorationRequestEnabled" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #caption><SearchText>{{ i18n.ts._juice.avatarDecorationRequestEnabledCaption }}</SearchText></template>
											</MkSwitch>
										</SearchMarker>
										<!-- JUICE: 申請フォームでカテゴリ・説明の入力を必須にするか(既定は任意) -->
										<SearchMarker :keywords="['avatar', 'decoration', 'request', 'category', 'required']">
											<MkSwitch v-model="form.state.avatarDecorationRequestRequireCategory" :disabled="!form.state.avatarDecorationRequestEnabled">
												<template #label><SearchLabel>{{ i18n.ts._juice.avatarDecorationRequestRequireCategory }}</SearchLabel><span v-if="form.modifiedStates.avatarDecorationRequestRequireCategory" class="_modified">{{ i18n.ts.modified }}</span></template>
											</MkSwitch>
										</SearchMarker>
										<SearchMarker :keywords="['avatar', 'decoration', 'request', 'description', 'required']">
											<MkSwitch v-model="form.state.avatarDecorationRequestRequireDescription" :disabled="!form.state.avatarDecorationRequestEnabled">
												<template #label><SearchLabel>{{ i18n.ts._juice.avatarDecorationRequestRequireDescription }}</SearchLabel><span v-if="form.modifiedStates.avatarDecorationRequestRequireDescription" class="_modified">{{ i18n.ts.modified }}</span></template>
											</MkSwitch>
										</SearchMarker>

										<FormLink to="/admin/avatar-decoration-requests">
											<template #icon><i class="ti ti-sparkles"></i></template>
											{{ i18n.ts._avatarDecorationRequestApprovals.title }}
										</FormLink>
									</div>
								</MkFolder>
							</SearchMarker>

							<SearchMarker v-slot="slotProps" :keywords="['contact', 'form', 'inquiry', 'support']">
								<MkFolder :defaultOpen="slotProps.isParentOfTarget">
									<template #icon><SearchIcon><i class="ti ti-mail"></i></SearchIcon></template>
									<template #label><SearchLabel>{{ i18n.ts._contactForm._userForm.contactForm }}</SearchLabel><span v-if="folderModified.contactForm" class="_modified">{{ i18n.ts.modified }}</span></template>
									<template #suffix>
										<i v-if="folderInvalid.contactForm" class="ti ti-alert-triangle" :class="$style.invalidMark" role="img" :aria-label="i18n.ts.invalidValue" :title="i18n.ts.invalidValue"></i>
										{{ onOff(form.savedState.contactFormEnabled) }}
									</template>

									<div class="_gaps_m">
										<SearchMarker :keywords="['contact', 'form', 'enable']">
											<MkSwitch v-model="form.state.contactFormEnabled">
												<template #label><SearchLabel>{{ i18n.ts._contactForm._settings.enable }}</SearchLabel><span v-if="form.modifiedStates.contactFormEnabled" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #caption><SearchText>{{ i18n.ts._contactForm._settings.enableDescription }}</SearchText></template>
											</MkSwitch>
										</SearchMarker>

										<SearchMarker :keywords="['contact', 'form', 'limit', 'rate']">
											<MkInput v-model="form.state.contactFormLimit" type="number" :min="NUMBER_RANGES.contactFormLimit.min" :max="NUMBER_RANGES.contactFormLimit.max" :disabled="!form.state.contactFormEnabled">
												<template #label><SearchLabel>{{ i18n.ts._contactForm._settings.limit }}</SearchLabel><span v-if="form.modifiedStates.contactFormLimit" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #caption><SearchText>{{ i18n.ts._contactForm._settings.limitDescription }}</SearchText></template>
											</MkInput>
											<div v-if="numberErrors.contactFormLimit != null" :class="$style.fieldError" role="alert">
												<i class="ti ti-alert-triangle" style="margin-right: 4px;"></i>
												{{ numberErrors.contactFormLimit }}
											</div>
										</SearchMarker>

										<SearchMarker :keywords="['contact', 'form', 'login', 'auth', 'required']">
											<MkSwitch v-model="form.state.contactFormRequireAuth" :disabled="!form.state.contactFormEnabled">
												<template #label><SearchLabel>{{ i18n.ts._contactForm._settings.requireAuth }}</SearchLabel><span v-if="form.modifiedStates.contactFormRequireAuth" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #caption><SearchText>{{ i18n.ts._contactForm._settings.requireAuthDescription }}</SearchText></template>
											</MkSwitch>
										</SearchMarker>

										<SearchMarker :keywords="['contact', 'form', 'length', 'content']">
											<MkInput v-model="form.state.contactFormContentMaxLength" type="number" :min="NUMBER_RANGES.contactFormContentMaxLength.min" :max="NUMBER_RANGES.contactFormContentMaxLength.max" :disabled="!form.state.contactFormEnabled">
												<template #label><SearchLabel>{{ i18n.ts._contactForm._settings.contentMaxLength }}</SearchLabel><span v-if="form.modifiedStates.contactFormContentMaxLength" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #caption><SearchText>{{ i18n.ts._contactForm._settings.contentMaxLengthDescription }}</SearchText></template>
											</MkInput>
											<div v-if="numberErrors.contactFormContentMaxLength != null" :class="$style.fieldError" role="alert">
												<i class="ti ti-alert-triangle" style="margin-right: 4px;"></i>
												{{ numberErrors.contactFormContentMaxLength }}
											</div>
										</SearchMarker>

										<div class="_gaps_s">
											<FormLink to="/admin/contact-form">
												<template #icon><i class="ti ti-mail"></i></template>
												{{ i18n.ts._contactForm._adminList.list }}
											</FormLink>
											<FormLink to="/admin/contact-form-categories">
												<template #icon><i class="ti ti-forms"></i></template>
												{{ i18n.ts._contactForm._category.categoryManagement }}
											</FormLink>
										</div>
									</div>
								</MkFolder>
							</SearchMarker>
						</div>
					</FormSection>
				</SearchMarker>

				<!-- 機能 -->
				<SearchMarker :keywords="['features', 'functions']">
					<FormSection>
						<template #label><SearchLabel>{{ i18n.ts._juice.adminGroupFeatures }}</SearchLabel></template>

						<div class="_gaps_s">
							<SearchMarker v-slot="slotProps" :keywords="['relay', 'timeline']">
								<MkFolder :defaultOpen="slotProps.isParentOfTarget">
									<template #icon><SearchIcon><i class="ti ti-broadcast"></i></SearchIcon></template>
									<template #label><SearchLabel>{{ i18n.ts._juice.relayTimeline }}</SearchLabel><span v-if="folderModified.relayTimeline" class="_modified">{{ i18n.ts.modified }}</span></template>
									<template #suffix>{{ onOff(form.savedState.relayTimelineEnabled) }}</template>

									<div class="_gaps_m">
										<SearchMarker :keywords="['relay', 'timeline', 'enable']">
											<MkSwitch v-model="form.state.relayTimelineEnabled">
												<template #label><SearchLabel>{{ i18n.ts._juice.relayTimelineEnabled }}</SearchLabel><span v-if="form.modifiedStates.relayTimelineEnabled" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #caption><SearchText>{{ i18n.ts._juice.relayTimelineEnabledCaption }}</SearchText></template>
											</MkSwitch>
										</SearchMarker>

										<FormLink to="/admin/relays">
											<template #icon><i class="ti ti-planet"></i></template>
											{{ i18n.ts.relays }}
										</FormLink>
									</div>
								</MkFolder>
							</SearchMarker>

							<SearchMarker v-slot="slotProps" :keywords="['media', 'timeline', 'gallery', 'attachment']">
								<MkFolder :defaultOpen="slotProps.isParentOfTarget">
									<template #icon><SearchIcon><i class="ti ti-photo"></i></SearchIcon></template>
									<template #label><SearchLabel>{{ i18n.ts._juice.mediaTimeline }}</SearchLabel><span v-if="folderModified.mediaTimeline" class="_modified">{{ i18n.ts.modified }}</span></template>
									<template #suffix>{{ onOff(form.savedState.mediaTimelineEnabled) }}</template>

									<div class="_gaps_m">
										<SearchMarker :keywords="['media', 'timeline', 'enable']">
											<MkSwitch v-model="form.state.mediaTimelineEnabled">
												<template #label><SearchLabel>{{ i18n.ts._juice.mediaTimelineEnabled }}</SearchLabel><span v-if="form.modifiedStates.mediaTimelineEnabled" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #caption><SearchText>{{ i18n.ts._juice.mediaTimelineEnabledCaption }}</SearchText></template>
											</MkSwitch>
										</SearchMarker>
									</div>
								</MkFolder>
							</SearchMarker>

							<SearchMarker v-slot="slotProps" :keywords="['ranking', 'user', 'period', 'count']">
								<MkFolder :defaultOpen="slotProps.isParentOfTarget">
									<template #icon><SearchIcon><i class="ti ti-trophy"></i></SearchIcon></template>
									<template #label><SearchLabel>{{ i18n.ts._juice.ranking }}</SearchLabel><span v-if="folderModified.ranking" class="_modified">{{ i18n.ts.modified }}</span></template>
									<template #suffix><i v-if="folderInvalid.ranking" class="ti ti-alert-triangle" :class="$style.invalidMark" role="img" :aria-label="i18n.ts.invalidValue" :title="i18n.ts.invalidValue"></i></template>

									<div class="_gaps_m">
										<SearchMarker :keywords="['ranking', 'period', 'hours']">
											<MkInput v-model="form.state.rankingAggregationPeriodHours" type="number" :min="NUMBER_RANGES.rankingAggregationPeriodHours.min">
												<template #label><SearchLabel>{{ i18n.ts._juice.rankingPeriodHours }}</SearchLabel><span v-if="form.modifiedStates.rankingAggregationPeriodHours" class="_modified">{{ i18n.ts.modified }}</span></template>
											</MkInput>
											<div v-if="numberErrors.rankingAggregationPeriodHours != null" :class="$style.fieldError" role="alert">
												<i class="ti ti-alert-triangle" style="margin-right: 4px;"></i>
												{{ numberErrors.rankingAggregationPeriodHours }}
											</div>
										</SearchMarker>
										<SearchMarker :keywords="['ranking', 'count', 'users']">
											<MkInput v-model="form.state.rankingDisplayCount" type="number" :min="NUMBER_RANGES.rankingDisplayCount.min" :max="NUMBER_RANGES.rankingDisplayCount.max">
												<template #label><SearchLabel>{{ i18n.ts._juice.rankingDisplayCount }}</SearchLabel><span v-if="form.modifiedStates.rankingDisplayCount" class="_modified">{{ i18n.ts.modified }}</span></template>
											</MkInput>
											<div v-if="numberErrors.rankingDisplayCount != null" :class="$style.fieldError" role="alert">
												<i class="ti ti-alert-triangle" style="margin-right: 4px;"></i>
												{{ numberErrors.rankingDisplayCount }}
											</div>
										</SearchMarker>
									</div>
								</MkFolder>
							</SearchMarker>

							<SearchMarker v-slot="slotProps" :keywords="['wrapped', 'year', 'review', 'recap']">
								<MkFolder :defaultOpen="slotProps.isParentOfTarget">
									<template #icon><SearchIcon><i class="ti ti-glass-full"></i></SearchIcon></template>
									<template #label><SearchLabel>JUICE Wrapped</SearchLabel><span v-if="folderModified.juiceWrapped" class="_modified">{{ i18n.ts.modified }}</span></template>
									<template #suffix>{{ onOff(form.savedState.juiceWrappedEnabled) }}</template>

									<div class="_gaps_m">
										<SearchMarker :keywords="['wrapped', 'year', 'enable']">
											<MkSwitch v-model="form.state.juiceWrappedEnabled">
												<template #label><SearchLabel>{{ i18n.ts._juice.juiceWrappedEnabled }}</SearchLabel><span v-if="form.modifiedStates.juiceWrappedEnabled" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #caption><SearchText>{{ i18n.ts._juice.juiceWrappedEnabledCaption }}</SearchText></template>
											</MkSwitch>
										</SearchMarker>
									</div>
								</MkFolder>
							</SearchMarker>

							<SearchMarker v-slot="slotProps" :keywords="['draw', 'drawing', 'room', 'chat', 'paint']">
								<MkFolder :defaultOpen="slotProps.isParentOfTarget">
									<template #icon><SearchIcon><i class="ti ti-palette"></i></SearchIcon></template>
									<template #label><SearchLabel>{{ i18n.ts._drawRoom.title }}</SearchLabel><span v-if="folderModified.drawRoom" class="_modified">{{ i18n.ts.modified }}</span></template>
									<template #suffix>
										<i v-if="folderInvalid.drawRoom" class="ti ti-alert-triangle" :class="$style.invalidMark" role="img" :aria-label="i18n.ts.invalidValue" :title="i18n.ts.invalidValue"></i>
										{{ onOff(form.savedState.drawRoomEnabled) }}
									</template>

									<div class="_gaps_m">
										<SearchMarker :keywords="['draw', 'room', 'enable']">
											<MkSwitch v-model="form.state.drawRoomEnabled">
												<template #label><SearchLabel>{{ i18n.ts._drawRoom.enabled }}</SearchLabel><span v-if="form.modifiedStates.drawRoomEnabled" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #caption><SearchText>{{ i18n.ts._drawRoom.enabledCaption }}</SearchText></template>
											</MkSwitch>
										</SearchMarker>
										<!-- JUICE: 1つの部屋の全員の線のデータ量の合計の上限 -->
										<SearchMarker :keywords="['draw', 'room', 'size', 'limit', 'megabytes']">
											<MkInput v-model="form.state.drawRoomMaxRoomMegabytes" type="number" :min="NUMBER_RANGES.drawRoomMaxRoomMegabytes.min" :max="NUMBER_RANGES.drawRoomMaxRoomMegabytes.max">
												<template #label><SearchLabel>{{ i18n.ts._drawRoom.maxRoomMegabytes }}</SearchLabel><span v-if="form.modifiedStates.drawRoomMaxRoomMegabytes" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #suffix>MB</template>
												<template #caption><SearchText>{{ i18n.ts._drawRoom.maxRoomMegabytesCaption }}</SearchText></template>
											</MkInput>
											<div v-if="numberErrors.drawRoomMaxRoomMegabytes != null" :class="$style.fieldError" role="alert">
												<i class="ti ti-alert-triangle" style="margin-right: 4px;"></i>
												{{ numberErrors.drawRoomMaxRoomMegabytes }}
											</div>
										</SearchMarker>
									</div>
								</MkFolder>
							</SearchMarker>

							<SearchMarker v-slot="slotProps" :keywords="['latex', 'math', 'formula', 'katex']">
								<MkFolder :defaultOpen="slotProps.isParentOfTarget">
									<template #icon><SearchIcon><i class="ti ti-math-function"></i></SearchIcon></template>
									<template #label><SearchLabel>{{ i18n.ts._juice.latex }}</SearchLabel><span v-if="folderModified.latex" class="_modified">{{ i18n.ts.modified }}</span></template>
									<template #suffix>{{ onOff(form.savedState.latexEnabled) }}</template>

									<div class="_gaps_m">
										<SearchMarker :keywords="['latex', 'math', 'enable']">
											<MkSwitch v-model="form.state.latexEnabled">
												<template #label><SearchLabel>{{ i18n.ts._juice.latexEnabled }}</SearchLabel><span v-if="form.modifiedStates.latexEnabled" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #caption><SearchText>{{ i18n.ts._juice.latexEnabledCaption }}</SearchText></template>
											</MkSwitch>
										</SearchMarker>
									</div>
								</MkFolder>
							</SearchMarker>

							<SearchMarker v-slot="slotProps" :keywords="['midi', 'player', 'music', 'size']">
								<MkFolder :defaultOpen="slotProps.isParentOfTarget">
									<template #icon><SearchIcon><i class="ti ti-piano"></i></SearchIcon></template>
									<template #label><SearchLabel>{{ i18n.ts._juice.midiPlayer }}</SearchLabel><span v-if="folderModified.midiPlayer" class="_modified">{{ i18n.ts.modified }}</span></template>
									<template #suffix>
										<i v-if="folderInvalid.midiPlayer" class="ti ti-alert-triangle" :class="$style.invalidMark" role="img" :aria-label="i18n.ts.invalidValue" :title="i18n.ts.invalidValue"></i>
										{{ midiPlayerMaxSizeText(form.savedState.midiPlayerMaxSizeKb) }}
									</template>

									<div class="_gaps_m">
										<SearchMarker :keywords="['midi', 'player', 'size', 'limit']">
											<MkInput v-model="form.state.midiPlayerMaxSizeKb" type="number" :min="NUMBER_RANGES.midiPlayerMaxSizeKb.min" :max="NUMBER_RANGES.midiPlayerMaxSizeKb.max">
												<template #label><SearchLabel>{{ i18n.ts._juice.midiPlayerMaxSize }}</SearchLabel><span v-if="form.modifiedStates.midiPlayerMaxSizeKb" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #caption><SearchText>{{ i18n.ts._juice.midiPlayerMaxSizeCaption }}</SearchText></template>
											</MkInput>
											<div v-if="numberErrors.midiPlayerMaxSizeKb != null" :class="$style.fieldError" role="alert">
												<i class="ti ti-alert-triangle" style="margin-right: 4px;"></i>
												{{ numberErrors.midiPlayerMaxSizeKb }}
											</div>
										</SearchMarker>
									</div>
								</MkFolder>
							</SearchMarker>
						</div>
					</FormSection>
				</SearchMarker>

				<!-- 連合 -->
				<SearchMarker :keywords="['federation', 'remote', 'activitypub']">
					<FormSection>
						<template #label><SearchLabel>{{ i18n.ts.federation }}</SearchLabel></template>

						<div class="_gaps_s">
							<!-- JUICE: リモートのユーザーのアイコンのデコレーション(Misskey系のサーバーのユーザーだけ) -->
							<SearchMarker v-slot="slotProps" :keywords="['remote', 'avatar', 'decoration']">
								<MkFolder :defaultOpen="slotProps.isParentOfTarget">
									<template #icon><SearchIcon><i class="ti ti-world"></i></SearchIcon></template>
									<template #label><SearchLabel>{{ i18n.ts._juice.remoteAvatarDecorations }}</SearchLabel><span v-if="folderModified.remoteAvatarDecorations" class="_modified">{{ i18n.ts.modified }}</span></template>
									<template #suffix>{{ onOff(form.savedState.remoteAvatarDecorationsEnabled) }}</template>

									<div class="_gaps_m">
										<SearchMarker :keywords="['remote', 'avatar', 'decoration', 'show']">
											<MkSwitch v-model="form.state.remoteAvatarDecorationsEnabled">
												<template #label><SearchLabel>{{ i18n.ts._juice.remoteAvatarDecorationsEnabled }}</SearchLabel><span v-if="form.modifiedStates.remoteAvatarDecorationsEnabled" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #caption><SearchText>{{ i18n.ts._juice.remoteAvatarDecorationsEnabledCaption }}</SearchText></template>
											</MkSwitch>
										</SearchMarker>
									</div>
								</MkFolder>
							</SearchMarker>

							<SearchMarker v-slot="slotProps" :keywords="['reaction', 'piggyback', 'remote', 'emoji']">
								<MkFolder :defaultOpen="slotProps.isParentOfTarget">
									<template #icon><SearchIcon><i class="ti ti-arrows-join"></i></SearchIcon></template>
									<template #label><SearchLabel>{{ i18n.ts._juice.reactionPiggyback }}</SearchLabel><span v-if="folderModified.reactionPiggyback" class="_modified">{{ i18n.ts.modified }}</span></template>
									<template #suffix>{{ onOff(form.savedState.reactionPiggybackOnRemoteEnabled) }}</template>

									<div class="_gaps_m">
										<SearchMarker :keywords="['reaction', 'piggyback', 'remote', 'emoji', 'allow']">
											<MkSwitch v-model="form.state.reactionPiggybackOnRemoteEnabled">
												<template #label><SearchLabel>{{ i18n.ts._juice.reactionPiggybackOnRemoteEnabled }}</SearchLabel><span v-if="form.modifiedStates.reactionPiggybackOnRemoteEnabled" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #caption><SearchText>{{ i18n.ts._juice.reactionPiggybackOnRemoteEnabledCaption }}</SearchText></template>
											</MkSwitch>
										</SearchMarker>

										<MkInfo v-if="form.state.reactionPiggybackOnRemoteEnabled" warn>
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

							<SearchMarker v-slot="slotProps" :keywords="['ai', 'generated', 'cw', 'fallback', 'content', 'warning']">
								<MkFolder :defaultOpen="slotProps.isParentOfTarget">
									<template #icon><SearchIcon><i class="ti ti-ai"></i></SearchIcon></template>
									<template #label><SearchLabel>{{ i18n.ts._juice.aiGeneratedFallbackCw }}</SearchLabel><span v-if="folderModified.aiGeneratedFallbackCw" class="_modified">{{ i18n.ts.modified }}</span></template>
									<template #suffix>{{ onOff(form.savedState.aiGeneratedFallbackCwEnabled) }}</template>

									<div class="_gaps_m">
										<SearchMarker :keywords="['ai', 'generated', 'cw', 'fallback']">
											<MkSwitch v-model="form.state.aiGeneratedFallbackCwEnabled">
												<template #label><SearchLabel>{{ i18n.ts._juice.aiGeneratedFallbackCwEnabled }}</SearchLabel><span v-if="form.modifiedStates.aiGeneratedFallbackCwEnabled" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #caption><SearchText>{{ i18n.ts._juice.aiGeneratedFallbackCwEnabledCaption }}</SearchText></template>
											</MkSwitch>
										</SearchMarker>
									</div>
								</MkFolder>
							</SearchMarker>

							<SearchMarker v-slot="slotProps" :keywords="['novel', 'cw', 'fallback', 'content', 'warning']">
								<MkFolder :defaultOpen="slotProps.isParentOfTarget">
									<template #icon><SearchIcon><i class="ti ti-book"></i></SearchIcon></template>
									<template #label><SearchLabel>{{ i18n.ts._juice.novelFallbackCw }}</SearchLabel><span v-if="folderModified.novelFallbackCw" class="_modified">{{ i18n.ts.modified }}</span></template>
									<template #suffix>{{ onOff(form.savedState.novelFallbackCwEnabled) }}</template>

									<div class="_gaps_m">
										<SearchMarker :keywords="['novel', 'cw', 'fallback']">
											<MkSwitch v-model="form.state.novelFallbackCwEnabled">
												<template #label><SearchLabel>{{ i18n.ts._juice.novelFallbackCwEnabled }}</SearchLabel><span v-if="form.modifiedStates.novelFallbackCwEnabled" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #caption><SearchText>{{ i18n.ts._juice.novelFallbackCwEnabledCaption }}</SearchText></template>
											</MkSwitch>
										</SearchMarker>
									</div>
								</MkFolder>
							</SearchMarker>

							<SearchMarker v-slot="slotProps" :keywords="['channel', 'federation', 'hashtag', 'prefix']">
								<MkFolder :defaultOpen="slotProps.isParentOfTarget">
									<template #icon><SearchIcon><i class="ti ti-device-tv"></i></SearchIcon></template>
									<template #label><SearchLabel>{{ i18n.ts._juice.channelFederationSettingsTitle }}</SearchLabel><span v-if="folderModified.channelFederation" class="_modified">{{ i18n.ts.modified }}</span></template>
									<template #suffix>
										<i v-if="folderInvalid.channelFederation" class="ti ti-alert-triangle" :class="$style.invalidMark" role="img" :aria-label="i18n.ts.invalidValue" :title="i18n.ts.invalidValue"></i>
										<span v-if="form.savedState.channelFederationTagPrefix !== ''" :class="$style.suffixText">#{{ form.savedState.channelFederationTagPrefix }}</span>
									</template>

									<div class="_gaps_m">
										<SearchMarker :keywords="['channel', 'federation', 'hashtag', 'prefix']">
											<MkInput v-model="form.state.channelFederationTagPrefix" :spellcheck="false">
												<template #label><SearchLabel>{{ i18n.ts._juice.channelFederationTagPrefix }}</SearchLabel><span v-if="form.modifiedStates.channelFederationTagPrefix" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #prefix>#</template>
												<template #caption><SearchText>{{ i18n.ts._juice.channelFederationTagPrefixDescription }}</SearchText></template>
											</MkInput>
											<div v-if="!channelFederationTagPrefixValid" :class="$style.fieldError" role="alert">
												<i class="ti ti-alert-triangle" style="margin-right: 4px;"></i>
												{{ i18n.ts._juice.channelFederationTagInvalid }}
											</div>
										</SearchMarker>
									</div>
								</MkFolder>
							</SearchMarker>
						</div>
					</FormSection>
				</SearchMarker>

				<!-- カスタマイズ -->
				<SearchMarker :keywords="['customize', 'customization', 'appearance']">
					<FormSection>
						<template #label><SearchLabel>{{ i18n.ts._juice.adminGroupCustomization }}</SearchLabel></template>

						<div class="_gaps_s">
							<SearchMarker v-slot="slotProps" :keywords="['splash', 'boot', 'loading', 'screen', 'text']">
								<MkFolder :defaultOpen="slotProps.isParentOfTarget">
									<template #icon><SearchIcon><i class="ti ti-loader-2"></i></SearchIcon></template>
									<template #label><SearchLabel>{{ i18n.ts._juice.splashSettingsTitle }}</SearchLabel><span v-if="folderModified.splash" class="_modified">{{ i18n.ts.modified }}</span></template>
									<template #suffix>
										<i v-if="folderInvalid.splash" class="ti ti-alert-triangle" :class="$style.invalidMark" role="img" :aria-label="i18n.ts.invalidValue" :title="i18n.ts.invalidValue"></i>
										<template v-if="form.savedState.customSplashText.trim() === ''">{{ i18n.ts.notSet }}</template>
									</template>

									<div class="_gaps_m">
										<SearchMarker :keywords="['splash', 'boot', 'loading', 'text']">
											<MkTextarea v-model="form.state.customSplashText">
												<template #label><SearchLabel>{{ i18n.ts._juice.customSplashText }}</SearchLabel><span v-if="form.modifiedStates.customSplashText" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #caption><SearchText>{{ i18n.ts._juice.customSplashTextDescription }}</SearchText> {{ i18n.tsx._juice.customSplashTextLineCountCaption({ current: customSplashTextLines.length, max: CUSTOM_SPLASH_TEXT_MAX_ITEMS }) }}</template>
											</MkTextarea>
											<div v-if="customSplashTextTooManyLines" :class="$style.fieldError" role="alert">
												<i class="ti ti-alert-triangle" style="margin-right: 4px;"></i>
												{{ i18n.ts._juice.customSplashTextTooManyLines }}
											</div>
											<div v-if="customSplashTextTooLongLineCount > 0" :class="$style.fieldError" role="alert">
												<i class="ti ti-alert-triangle" style="margin-right: 4px;"></i>
												{{ i18n.tsx._juice.customSplashTextLineTooLong({ n: customSplashTextTooLongLineCount }) }}
											</div>
										</SearchMarker>
									</div>
								</MkFolder>
							</SearchMarker>

							<SearchMarker v-slot="slotProps" :keywords="['head', 'meta', 'tag', 'ogp', 'verification']">
								<MkFolder :defaultOpen="slotProps.isParentOfTarget">
									<template #icon><SearchIcon><i class="ti ti-code"></i></SearchIcon></template>
									<template #label><SearchLabel>{{ i18n.ts._juice.customHeadTagsTitle }}</SearchLabel><span v-if="folderModified.customHeadTags" class="_modified">{{ i18n.ts.modified }}</span></template>
									<template #suffix>
										<i v-if="folderInvalid.customHeadTags" class="ti ti-alert-triangle" :class="$style.invalidMark" role="img" :aria-label="i18n.ts.invalidValue" :title="i18n.ts.invalidValue"></i>
										<template v-if="form.savedState.customHeadTags.trim() === ''">{{ i18n.ts.notSet }}</template>
									</template>

									<div class="_gaps_m">
										<SearchMarker :keywords="['head', 'meta', 'link', 'tag']">
											<MkTextarea v-model="form.state.customHeadTags" code>
												<template #label><SearchLabel>{{ i18n.ts._juice.customHeadTags }}</SearchLabel><span v-if="form.modifiedStates.customHeadTags" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #caption><SearchText>{{ i18n.ts._juice.customHeadTagsDescription }}</SearchText></template>
											</MkTextarea>
											<div v-if="customHeadTagsTooLong" :class="$style.fieldError" role="alert">
												<i class="ti ti-alert-triangle" style="margin-right: 4px;"></i>
												{{ i18n.tsx._juice.customHeadTagsTooLong({ max: CUSTOM_HEAD_TAGS_MAX_LENGTH }) }}
											</div>
										</SearchMarker>
									</div>
								</MkFolder>
							</SearchMarker>

							<SearchMarker v-slot="slotProps" :keywords="['email', 'language', 'default']">
								<MkFolder :defaultOpen="slotProps.isParentOfTarget">
									<template #icon><SearchIcon><i class="ti ti-language"></i></SearchIcon></template>
									<template #label><SearchLabel>{{ i18n.ts._juice.defaultEmailLang }}</SearchLabel><span v-if="folderModified.defaultEmailLang" class="_modified">{{ i18n.ts.modified }}</span></template>
									<template #suffix>{{ langName(form.savedState.defaultEmailLang) }}</template>

									<div class="_gaps_m">
										<SearchMarker :keywords="['email', 'language', 'default']">
											<MkSelect v-model="form.state.defaultEmailLang" :items="langs.map(x => ({ label: x[1], value: x[0] }))">
												<template #label><SearchLabel>{{ i18n.ts.language }}</SearchLabel><span v-if="form.modifiedStates.defaultEmailLang" class="_modified">{{ i18n.ts.modified }}</span></template>
												<template #caption><SearchText>{{ i18n.ts._juice.defaultEmailLangCaption }}</SearchText></template>
											</MkSelect>
										</SearchMarker>
									</div>
								</MkFolder>
							</SearchMarker>
						</div>
					</FormSection>
				</SearchMarker>
			</div>
		</SearchMarker>
	</div>

	<!-- JUICE: 変更があるときだけ、画面の下に「n件の変更があります・破棄・保存」を出す(どのフォルダーを開いていても保存できる) -->
	<template #footer>
		<div v-if="form.modified.value" :class="$style.footer">
			<div class="_spacer" style="--MI_SPACER-w: 700px; --MI_SPACER-min: 16px; --MI_SPACER-max: 16px;">
				<MkFormFooter :form="footerForm" :canSaving="canSave"/>
			</div>
		</div>
	</template>
</PageWithHeader>
</template>

<script lang="ts" setup>
import { ref, computed, watch } from 'vue';
import { langs, apiUrl } from '@@/js/config.js';
import MkFolder from '@/components/MkFolder.vue';
import MkInfo from '@/components/MkInfo.vue';
import MkSwitch from '@/components/MkSwitch.vue';
import MkInput from '@/components/MkInput.vue';
import MkTextarea from '@/components/MkTextarea.vue';
import MkSelect from '@/components/MkSelect.vue';
import MkFormFooter from '@/components/MkFormFooter.vue';
import FormSection from '@/components/form/section.vue';
import FormLink from '@/components/form/link.vue';
import * as os from '@/os.js';
import { misskeyApi } from '@/utility/misskey-api.js';
import { isValidChannelFederationTagPrefix } from '@/utility/juice-channel-federation-tag.js';
import { juicePublicSettingsCache } from '@/cache.js';
import { FOLLOW_APPROVAL_MAX_SECONDS, FOLLOW_APPROVAL_UNIT_SECONDS, followApprovalPeriodFromSeconds, followApprovalPeriodToSeconds } from '@/utility/follow-approval.js';
import type { FollowApprovalPeriodUnit } from '@/utility/follow-approval.js';
import { useForm } from '@/composables/use-form.js';
import { i18n } from '@/i18n.js';
import { definePage } from '@/page.js';

const settings = await misskeyApi('admin/juice/settings');

// JUICE: 運営の承認が要るインポートの種類
const IMPORT_APPROVAL_TYPES = ['following', 'muting', 'blocking', 'userLists', 'antennas'] as const;
type ImportApprovalType = (typeof IMPORT_APPROVAL_TYPES)[number];

// JUICE: 「新しいアカウントからのフォローを承認制にする」の既定値。設定の「プライバシー」と同じ形(無効・期間を指定する)で編集する
type FollowApprovalDefaultState = {
	mode: 'disabled' | 'custom';
	amount: number | null;
	unit: FollowApprovalPeriodUnit;
};

function followApprovalDefaultState(seconds: number): FollowApprovalDefaultState {
	return {
		mode: seconds === 0 ? 'disabled' : 'custom',
		...followApprovalPeriodFromSeconds(seconds || 86400),
	};
}

function followApprovalDefaultSeconds(state: FollowApprovalDefaultState): number | null {
	return state.mode === 'disabled' ? 0 : followApprovalPeriodToSeconds(state.amount, state.unit);
}

// JUICE: 連携ログイン(Discord/Google/GitHub/GitLab/Microsoft)。プロバイダとも設定項目の形が同じなので、
// 入力欄はv-forで出し、フォームのキー(discordOauthEnabled など)はoauthKeyで組み立てる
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

function oauthKey<P extends OauthProvider, S extends 'Enabled' | 'ClientId' | 'ClientSecret'>(provider: P, suffix: S) {
	return `${provider}Oauth${suffix}` as const;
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

// JUICE: プロバイダ共通のコールバックURL(プロバイダとも同じ2つを各サービスのOAuthアプリに
// 登録してもらう必要があるため、管理画面にそのまま表示して手作業でのタイプミスを防ぐ)
const oauthRedirectUris = {
	link: `${apiUrl}/oauth-login/link-callback`,
	signin: `${apiUrl}/oauth-login/signin-callback`,
};

// JUICE: 上限(行数・1行あたりの文字数・文字数)はadmin/juice/update-settingsのparamDefと合わせている
const CUSTOM_SPLASH_TEXT_MAX_ITEMS = 20;
const CUSTOM_SPLASH_TEXT_MAX_LENGTH = 256;
const CUSTOM_HEAD_TAGS_MAX_LENGTH = 8192;

// JUICE: 配列は1行1件のテキストエリアとして編集する(空行は無視する)
function splitCustomSplashText(input: string): string[] {
	return input.split('\n').map(x => x.trim()).filter(x => x.length > 0);
}

// 許可するドメインは、1行に1つで入れる(空白・カンマで区切って並べてもよい)。上限(件数・長さ)はadmin/juice/update-settingsのparamDefと合わせる
function splitDisposableEmailAllowDomains(input: string): string[] {
	return input.split(/[\s,]+/).filter(x => x.length > 0 && x.length <= 253).slice(0, 1000);
}

// JUICE: 画面の入力欄の値をまとめたフォーム。「変更あり」と変更の件数はこのキーの単位で数える。キーはほぼ1つの入力欄に1つだが、
// インポートの承認(スイッチ5つ)とフォローの承認制(ローカル・リモートそれぞれの選択と期間)は、まとめて1つのキーにしている。
// サーバーに送る形(update-settingsのパラメータ)にはtoPayloadで直す
const form = useForm({
	approvalRequiredForSignup: settings.approvalRequiredForSignup,
	signupReasonRequired: settings.signupReasonRequired,
	signupReasonMaxLength: settings.signupReasonMaxLength,
	invitationRegistrationEnabled: settings.invitationRegistrationEnabled,
	exploreOtherServersEnabled: settings.exploreOtherServersEnabled,
	defaultEmailLang: settings.defaultEmailLang,
	emojiRequestEnabled: settings.emojiRequestEnabled,
	emojiRequestRequireCategory: settings.emojiRequestRequireCategory,
	emojiRequestRequireTags: settings.emojiRequestRequireTags,
	emojiRequestRequireLicense: settings.emojiRequestRequireLicense,
	avatarDecorationRequestEnabled: settings.avatarDecorationRequestEnabled,
	avatarDecorationRequestRequireCategory: settings.avatarDecorationRequestRequireCategory,
	avatarDecorationRequestRequireDescription: settings.avatarDecorationRequestRequireDescription,
	remoteAvatarDecorationsEnabled: settings.remoteAvatarDecorationsEnabled,
	rankingAggregationPeriodHours: settings.rankingAggregationPeriodHours,
	rankingDisplayCount: settings.rankingDisplayCount,
	relayTimelineEnabled: settings.relayTimelineEnabled,
	mediaTimelineEnabled: settings.mediaTimelineEnabled,
	juiceWrappedEnabled: settings.juiceWrappedEnabled,
	// 入力欄はKB、サーバーに送るのはバイト
	midiPlayerMaxSizeKb: settings.midiPlayerMaxSize / 1024,
	latexEnabled: settings.latexEnabled,
	drawRoomEnabled: settings.drawRoomEnabled,
	drawRoomMaxRoomMegabytes: settings.drawRoomMaxRoomMegabytes,
	reactionPiggybackOnRemoteEnabled: settings.reactionPiggybackOnRemoteEnabled,
	contactFormEnabled: settings.contactFormEnabled,
	contactFormLimit: settings.contactFormLimit,
	contactFormRequireAuth: settings.contactFormRequireAuth,
	contactFormContentMaxLength: settings.contactFormContentMaxLength,
	customSplashText: settings.customSplashText.join('\n'),
	// JUICE: 各ページの<head>に足すタグ(<meta>・<link>だけ反映される)
	customHeadTags: settings.customHeadTags,
	// JUICE: チャンネルの連合用のハッシュタグの前に付ける文字(英数字と_だけ、空でもよい)
	channelFederationTagPrefix: settings.channelFederationTagPrefix,
	importApprovalRequiredTypes: [...settings.importApprovalRequiredTypes] as ImportApprovalType[],
	followApprovalDefaultLocal: followApprovalDefaultState(settings.followApprovalDefaultLocalSeconds),
	followApprovalDefaultRemote: followApprovalDefaultState(settings.followApprovalDefaultRemoteSeconds),
	blockEmailDotAliasRegistration: settings.blockEmailDotAliasRegistration,
	blockEmailPlusAliasRegistration: settings.blockEmailPlusAliasRegistration,
	disposableEmailBlocklistEnabled: settings.disposableEmailBlocklistEnabled,
	disposableEmailAllowDomains: settings.disposableEmailAllowDomains.join('\n'),
	aiGeneratedFallbackCwEnabled: settings.aiGeneratedFallbackCwEnabled,
	novelFallbackCwEnabled: settings.novelFallbackCwEnabled,
	discordOauthEnabled: settings.discordOauthEnabled,
	discordOauthClientId: settings.discordOauthClientId ?? '',
	discordOauthClientSecret: settings.discordOauthClientSecret ?? '',
	googleOauthEnabled: settings.googleOauthEnabled,
	googleOauthClientId: settings.googleOauthClientId ?? '',
	googleOauthClientSecret: settings.googleOauthClientSecret ?? '',
	githubOauthEnabled: settings.githubOauthEnabled,
	githubOauthClientId: settings.githubOauthClientId ?? '',
	githubOauthClientSecret: settings.githubOauthClientSecret ?? '',
	gitlabOauthEnabled: settings.gitlabOauthEnabled,
	gitlabOauthClientId: settings.gitlabOauthClientId ?? '',
	gitlabOauthClientSecret: settings.gitlabOauthClientSecret ?? '',
	microsoftOauthEnabled: settings.microsoftOauthEnabled,
	microsoftOauthClientId: settings.microsoftOauthClientId ?? '',
	microsoftOauthClientSecret: settings.microsoftOauthClientSecret ?? '',
}, async (state) => {
	const payload = toPayload(state);
	await os.apiWithDialog('admin/juice/update-settings', payload);
	// JUICE: このブラウザの公開設定の覚えを捨てる(チャンネルの連合用のハッシュタグの前に付ける文字・フォローの承認制の既定値などを、すぐ反映する)
	juicePublicSettingsCache.delete();
});

type FormState = typeof form.state;
type FormKey = keyof FormState;

// JUICE: 保存した後の値を読み直す(許可するドメインは、サーバーが形の正しいものだけにそろえて保存する。
// 入れたものが保存されなかったときに気付けるよう、欄にも反映する)。
// 読み直しは保存の処理(useFormに渡した関数)の中では待たない。useFormは保存の処理が終わった時点の欄の値を「保存済み」にするので、
// 中で待つと、待っている間に書き換えた欄まで、送っていないのに保存済みになってしまう
let reloadCount = 0;

async function reloadSavedSettings() {
	const count = ++reloadCount;
	try {
		const saved = await misskeyApi('admin/juice/settings');
		// 続けて保存したときは、最後の保存の後の読み直しだけを使う(前の読み直しが遅れて届いても、古い値で上書きしない)
		if (count !== reloadCount) return;
		const allowDomains = saved.disposableEmailAllowDomains.join('\n');
		// 読み直している間に欄を書き換えていたら、その入力は消さない(「変更あり」のまま残る)
		const untouched = form.state.disposableEmailAllowDomains === form.savedState.disposableEmailAllowDomains;
		form.savedState.disposableEmailAllowDomains = allowDomains;
		if (untouched) form.state.disposableEmailAllowDomains = allowDomains;
		disposableEmailBlocklistStatus.value = { count: saved.disposableEmailBlocklistCount, fetchedAt: saved.disposableEmailBlocklistFetchedAt };
	} catch {
		// 読み直せなくても、保存はできている
	}
}

// JUICE: 保存バーに渡すフォーム。保存に失敗したときは os.apiWithDialog がエラーを表示するので、ここでは失敗を受け流すだけにする
// (フォームは「変更あり」のまま残り、直してもう一度保存できる)
const footerForm = {
	...form,
	save: async () => {
		try {
			await form.save();
		} catch {
			return; // エラーは表示済み
		}
		await reloadSavedSettings();
	},
};

// JUICE: 数値の欄に入れられる範囲。admin/juice/update-settingsのparamDefと合わせている(maxがnullなら上限なし)。
// 空や範囲の外のまま送ると、サーバーは「パラメータエラー」と答えるだけでどの欄か分からないので、送る前に欄の下に出して保存を止める
// 小数でもよい欄(fraction)は、上限のあるものだけ(エラーの文を、上限のある形でしか用意していない)
type NumberRange = { min: number; max: number | null; fraction?: false } | { min: number; max: number; fraction: true };
const NUMBER_RANGES = {
	signupReasonMaxLength: { min: 1, max: null },
	contactFormLimit: { min: 1, max: 100 },
	contactFormContentMaxLength: { min: 20, max: 10000 },
	rankingAggregationPeriodHours: { min: 1, max: null },
	rankingDisplayCount: { min: 1, max: 100 },
	drawRoomMaxRoomMegabytes: { min: 16, max: 512 },
	// 欄はKB(サーバーは1024バイト〜50MiB)。バイトに直して送るので、小数でもよい
	midiPlayerMaxSizeKb: { min: 1, max: 50 * 1024, fraction: true },
} as const satisfies Partial<Record<FormKey, NumberRange>>;
type NumberKey = keyof typeof NUMBER_RANGES;

function numberError(range: NumberRange, value: unknown): string | null {
	const valid = typeof value === 'number' && (range.fraction ? Number.isFinite(value) : Number.isInteger(value)) && value >= range.min && (range.max == null || value <= range.max);
	if (valid) return null;
	if (range.fraction) return i18n.tsx._juice.numberRangeErrorDecimal({ min: range.min, max: range.max });
	if (range.max == null) return i18n.tsx._juice.numberMinError({ min: range.min });
	return i18n.tsx._juice.numberRangeError({ min: range.min, max: range.max });
}

// 欄ごとのエラーの文(問題が無ければnull)
const numberErrors = computed(() => {
	const result = {} as Record<NumberKey, string | null>;
	for (const key of Object.keys(NUMBER_RANGES) as NumberKey[]) {
		result[key] = numberError(NUMBER_RANGES[key], form.state[key]);
	}
	return result;
});

// JUICE: 機能をオフにすると、その中の数値の欄は操作できなくなる。誤った値のまま操作できなくなると、直せないのに保存も止まってしまうので、
// オフにした時点で、誤りのある欄だけ保存済みの値に戻す(正しい値に変えてある欄はそのまま残す)
function restoreInvalidNumbers(keys: NumberKey[]) {
	for (const key of keys) {
		if (numberErrors.value[key] != null) form.state[key] = form.savedState[key];
	}
}

watch(() => form.state.approvalRequiredForSignup, (enabled) => {
	if (!enabled) restoreInvalidNumbers(['signupReasonMaxLength']);
});

watch(() => form.state.contactFormEnabled, (enabled) => {
	if (!enabled) restoreInvalidNumbers(['contactFormLimit', 'contactFormContentMaxLength']);
});

function toPayload(state: FormState) {
	return {
		approvalRequiredForSignup: state.approvalRequiredForSignup,
		signupReasonRequired: state.signupReasonRequired,
		signupReasonMaxLength: state.signupReasonMaxLength,
		invitationRegistrationEnabled: state.invitationRegistrationEnabled,
		exploreOtherServersEnabled: state.exploreOtherServersEnabled,
		defaultEmailLang: state.defaultEmailLang,
		emojiRequestEnabled: state.emojiRequestEnabled,
		emojiRequestRequireCategory: state.emojiRequestRequireCategory,
		emojiRequestRequireTags: state.emojiRequestRequireTags,
		emojiRequestRequireLicense: state.emojiRequestRequireLicense,
		avatarDecorationRequestEnabled: state.avatarDecorationRequestEnabled,
		avatarDecorationRequestRequireCategory: state.avatarDecorationRequestRequireCategory,
		avatarDecorationRequestRequireDescription: state.avatarDecorationRequestRequireDescription,
		remoteAvatarDecorationsEnabled: state.remoteAvatarDecorationsEnabled,
		rankingAggregationPeriodHours: state.rankingAggregationPeriodHours,
		rankingDisplayCount: state.rankingDisplayCount,
		relayTimelineEnabled: state.relayTimelineEnabled,
		mediaTimelineEnabled: state.mediaTimelineEnabled,
		juiceWrappedEnabled: state.juiceWrappedEnabled,
		midiPlayerMaxSize: Math.round(state.midiPlayerMaxSizeKb * 1024),
		latexEnabled: state.latexEnabled,
		drawRoomEnabled: state.drawRoomEnabled,
		drawRoomMaxRoomMegabytes: state.drawRoomMaxRoomMegabytes,
		reactionPiggybackOnRemoteEnabled: state.reactionPiggybackOnRemoteEnabled,
		contactFormEnabled: state.contactFormEnabled,
		contactFormLimit: state.contactFormLimit,
		contactFormRequireAuth: state.contactFormRequireAuth,
		contactFormContentMaxLength: state.contactFormContentMaxLength,
		customSplashText: splitCustomSplashText(state.customSplashText),
		customHeadTags: state.customHeadTags,
		channelFederationTagPrefix: state.channelFederationTagPrefix,
		importApprovalRequiredTypes: state.importApprovalRequiredTypes,
		followApprovalDefaultLocalSeconds: followApprovalDefaultSeconds(state.followApprovalDefaultLocal) ?? undefined,
		followApprovalDefaultRemoteSeconds: followApprovalDefaultSeconds(state.followApprovalDefaultRemote) ?? undefined,
		blockEmailDotAliasRegistration: state.blockEmailDotAliasRegistration,
		blockEmailPlusAliasRegistration: state.blockEmailPlusAliasRegistration,
		disposableEmailBlocklistEnabled: state.disposableEmailBlocklistEnabled,
		disposableEmailAllowDomains: splitDisposableEmailAllowDomains(state.disposableEmailAllowDomains),
		aiGeneratedFallbackCwEnabled: state.aiGeneratedFallbackCwEnabled,
		novelFallbackCwEnabled: state.novelFallbackCwEnabled,
		discordOauthEnabled: state.discordOauthEnabled,
		discordOauthClientId: state.discordOauthClientId || null,
		discordOauthClientSecret: state.discordOauthClientSecret || null,
		googleOauthEnabled: state.googleOauthEnabled,
		googleOauthClientId: state.googleOauthClientId || null,
		googleOauthClientSecret: state.googleOauthClientSecret || null,
		githubOauthEnabled: state.githubOauthEnabled,
		githubOauthClientId: state.githubOauthClientId || null,
		githubOauthClientSecret: state.githubOauthClientSecret || null,
		gitlabOauthEnabled: state.gitlabOauthEnabled,
		gitlabOauthClientId: state.gitlabOauthClientId || null,
		gitlabOauthClientSecret: state.gitlabOauthClientSecret || null,
		microsoftOauthEnabled: state.microsoftOauthEnabled,
		microsoftOauthClientId: state.microsoftOauthClientId || null,
		microsoftOauthClientSecret: state.microsoftOauthClientSecret || null,
	};
}

// JUICE: フォルダーごとの、中に入っている入力欄(フォームのキー)。閉じているフォルダーにも「変更あり」を出すのに使う
const folderKeys = {
	approvalSignup: ['approvalRequiredForSignup', 'signupReasonRequired', 'signupReasonMaxLength'],
	invitationEntrance: ['invitationRegistrationEnabled'],
	exploreOtherServers: ['exploreOtherServersEnabled'],
	oauthLogin: oauthProviders.flatMap(provider => [oauthKey(provider, 'Enabled'), oauthKey(provider, 'ClientId'), oauthKey(provider, 'ClientSecret')]),
	emailRestrictions: ['blockEmailDotAliasRegistration', 'blockEmailPlusAliasRegistration', 'disposableEmailBlocklistEnabled', 'disposableEmailAllowDomains'],
	followApprovalDefault: ['followApprovalDefaultLocal', 'followApprovalDefaultRemote'],
	importApproval: ['importApprovalRequiredTypes'],
	emojiRequest: ['emojiRequestEnabled', 'emojiRequestRequireCategory', 'emojiRequestRequireTags', 'emojiRequestRequireLicense'],
	avatarDecorationRequest: ['avatarDecorationRequestEnabled', 'avatarDecorationRequestRequireCategory', 'avatarDecorationRequestRequireDescription'],
	contactForm: ['contactFormEnabled', 'contactFormLimit', 'contactFormRequireAuth', 'contactFormContentMaxLength'],
	relayTimeline: ['relayTimelineEnabled'],
	mediaTimeline: ['mediaTimelineEnabled'],
	juiceWrapped: ['juiceWrappedEnabled'],
	ranking: ['rankingAggregationPeriodHours', 'rankingDisplayCount'],
	drawRoom: ['drawRoomEnabled', 'drawRoomMaxRoomMegabytes'],
	latex: ['latexEnabled'],
	midiPlayer: ['midiPlayerMaxSizeKb'],
	remoteAvatarDecorations: ['remoteAvatarDecorationsEnabled'],
	reactionPiggyback: ['reactionPiggybackOnRemoteEnabled'],
	aiGeneratedFallbackCw: ['aiGeneratedFallbackCwEnabled'],
	novelFallbackCw: ['novelFallbackCwEnabled'],
	channelFederation: ['channelFederationTagPrefix'],
	splash: ['customSplashText'],
	customHeadTags: ['customHeadTags'],
	defaultEmailLang: ['defaultEmailLang'],
} satisfies Record<string, FormKey[]>;

const folderModified = computed(() => {
	const result = {} as Record<keyof typeof folderKeys, boolean>;
	for (const folder of Object.keys(folderKeys) as (keyof typeof folderKeys)[]) {
		result[folder] = folderKeys[folder].some(key => form.modifiedStates[key]);
	}
	return result;
});

function onOff(enabled: boolean): string {
	return enabled ? i18n.ts.enabled : i18n.ts.disabled;
}

// JUICE: MIDIの上限は、ちょうどMB単位ならMB、そうでなければ欄と同じKBで出す(丸めて実際と違う数字を見せない)
function midiPlayerMaxSizeText(kb: number): string {
	return kb >= 1024 && kb % 1024 === 0 ? `${kb / 1024}MB` : `${kb}KB`;
}

function langName(lang: string): string {
	return langs.find(x => x[0] === lang)?.[1] ?? lang;
}

const followApprovalRows = [
	{ key: 'followApprovalDefaultLocal', label: i18n.ts._followApproval.local, caption: i18n.ts._followApproval.localDescription },
	{ key: 'followApprovalDefaultRemote', label: i18n.ts._followApproval.remote, caption: i18n.ts._followApproval.remoteDescription },
] as const;
const followApprovalDefaultModes = [
	{ label: i18n.ts.disabled, value: 'disabled' },
	{ label: i18n.ts._followApproval.custom, value: 'custom' },
];
const followApprovalDefaultUnits = [
	{ label: i18n.ts._time.hour, value: 'hour' },
	{ label: i18n.ts._time.day, value: 'day' },
];
const followApprovalDefaultInvalid = computed(() => followApprovalRows.some(row => followApprovalDefaultSeconds(form.state[row.key]) == null));

// JUICE: 「無効」にすると期間の欄は隠れ、送る値は0秒になる。隠れた欄に入力が残っていると、送る値は変わらないのに「変更あり」になったり、
// 空欄のまま残って保存しても「変更あり」が消えなかったりするので、保存済みの値に戻しておく
function setFollowApprovalDefaultMode(key: (typeof followApprovalRows)[number]['key'], mode: FollowApprovalDefaultState['mode']) {
	const state = form.state[key];
	state.mode = mode;
	if (mode === 'disabled') {
		state.amount = form.savedState[key].amount;
		state.unit = form.savedState[key].unit;
	}
}

function setImportApprovalRequired(type: ImportApprovalType, required: boolean) {
	// 並びは決まった順(サーバーが返すのと同じ順)にそろえる。オフにしてオンに戻したとき、並びが違うだけで「変更あり」にならないようにする
	form.state.importApprovalRequiredTypes = IMPORT_APPROVAL_TYPES.filter(t => t === type ? required : form.state.importApprovalRequiredTypes.includes(t));
}

function importApprovalTypeModified(type: ImportApprovalType): boolean {
	return form.state.importApprovalRequiredTypes.includes(type) !== form.savedState.importApprovalRequiredTypes.includes(type);
}

// 連携ログインが有効なプロバイダ(保存済みの値)。フォルダーを閉じたままでも、どれが有効か分かるようにアイコンで出す
const enabledOauthProviders = computed(() => oauthProviders.filter(provider => form.savedState[oauthKey(provider, 'Enabled')]));
const oauthProviderModified = computed(() => {
	const result = {} as Record<OauthProvider, boolean>;
	for (const provider of oauthProviders) {
		result[provider] = form.modifiedStates[oauthKey(provider, 'Enabled')] || form.modifiedStates[oauthKey(provider, 'ClientId')] || form.modifiedStates[oauthKey(provider, 'ClientSecret')];
	}
	return result;
});

const customSplashTextLines = computed(() => splitCustomSplashText(form.state.customSplashText));
const customSplashTextTooManyLines = computed(() => customSplashTextLines.value.length > CUSTOM_SPLASH_TEXT_MAX_ITEMS);
const customSplashTextTooLongLineCount = computed(() => customSplashTextLines.value.filter(x => x.length > CUSTOM_SPLASH_TEXT_MAX_LENGTH).length);
const customSplashTextInvalid = computed(() => customSplashTextTooManyLines.value || customSplashTextTooLongLineCount.value > 0);
// サーバー側の文字数(maxLength)と同じく、絵文字などもコードポイントで1文字と数える
const customHeadTagsTooLong = computed(() => [...form.state.customHeadTags].length > CUSTOM_HEAD_TAGS_MAX_LENGTH);
const channelFederationTagPrefixValid = computed(() => isValidChannelFederationTagPrefix(form.state.channelFederationTagPrefix));
// 一覧の状態(件数と取得した日時)。保存した後に読み直す
const disposableEmailBlocklistStatus = ref({ count: settings.disposableEmailBlocklistCount, fetchedAt: settings.disposableEmailBlocklistFetchedAt });

// JUICE: 入力に誤りがあるフォルダー(閉じていても警告のアイコンを出す)。誤りがある間は保存できない
const folderInvalid = computed(() => ({
	approvalSignup: numberErrors.value.signupReasonMaxLength != null,
	followApprovalDefault: followApprovalDefaultInvalid.value,
	contactForm: numberErrors.value.contactFormLimit != null || numberErrors.value.contactFormContentMaxLength != null,
	ranking: numberErrors.value.rankingAggregationPeriodHours != null || numberErrors.value.rankingDisplayCount != null,
	drawRoom: numberErrors.value.drawRoomMaxRoomMegabytes != null,
	midiPlayer: numberErrors.value.midiPlayerMaxSizeKb != null,
	channelFederation: !channelFederationTagPrefixValid.value,
	splash: customSplashTextInvalid.value,
	customHeadTags: customHeadTagsTooLong.value,
}));
// 数値の欄は numberErrors も直接見る(NUMBER_RANGES に欄を足して上の対応を書き忘れても、保存は止まるようにする)
const canSave = computed(() => !Object.values(folderInvalid.value).some(invalid => invalid) && Object.values(numberErrors.value).every(error => error == null));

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

// フォルダーの見出しの右側に出す、有効なプロバイダのアイコン
.suffixIcons {
	display: inline-flex;
	gap: 6px;
	vertical-align: middle;
}

// フォルダーの見出しの右側に出す文字が長いときは、見出しを押しつぶさないように途中で切る
.suffixText {
	display: inline-block;
	max-width: 10em;
	overflow: hidden;
	text-overflow: ellipsis;
	vertical-align: bottom;
}

.invalidMark {
	margin-right: 4px;
	color: var(--MI_THEME-error);
}

.footer {
	-webkit-backdrop-filter: var(--MI-blur, blur(15px));
	backdrop-filter: var(--MI-blur, blur(15px));
}
</style>
