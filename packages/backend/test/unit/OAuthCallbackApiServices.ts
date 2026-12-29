/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

// JUICE: 連携ログインのコールバック(プロバイダからの戻り先)が、回数の上限に達したリクエストを
// stateを消費する前に断ることを確かめる。
// 回数の制限(RateLimiterService)はテスト環境では常に無効なので、e2eテスト(e2e/oauth-login.ts)ではこの経路を通せない
import { describe, expect, test, vi } from 'vitest';
import { OAuthSigninCallbackApiService } from '@/server/api/OAuthSigninCallbackApiService.js';
import { OAuthLinkCallbackApiService } from '@/server/api/OAuthLinkCallbackApiService.js';
import type { Config } from '@/config.js';
import type { IdService } from '@/core/IdService.js';
import type { LoggerService } from '@/core/LoggerService.js';
import type { JuiceSettingsService } from '@/core/JuiceSettingsService.js';
import type { OAuthLoginService } from '@/core/OAuthLoginService.js';
import type { NotificationService } from '@/core/NotificationService.js';
import type { EmailService } from '@/core/email/EmailService.js';
import type { EmailI18nService } from '@/core/EmailI18nService.js';
import type { RateLimiterService } from '@/server/api/RateLimiterService.js';
import type { SigninsRepository, UserOauthConnectionsRepository, UserProfilesRepository, UsersRepository } from '@/models/_.js';
import type { FastifyReply, FastifyRequest } from 'fastify';

type LimitResult = Awaited<ReturnType<RateLimiterService['limit']>>;

// 上限に達したことは、例外ではなく戻り値で知らされる
const exceeded: LimitResult = { code: 'RATE_LIMIT_EXCEEDED', info: { total: 60, remaining: 0, reset: 0, resetMs: 0 } };

const loggerService = {
	getLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
} as unknown as LoggerService;

function createConfig(enableIpRateLimit: boolean) {
	return { url: 'https://example.com', enableIpRateLimit } as Config;
}

function createRequest() {
	return {
		ip: '127.0.0.1',
		headers: {},
		query: { code: 'code', state: 'state' },
	} as unknown as FastifyRequest;
}

function createReply() {
	const reply = {
		statusCode: 200,
		code: vi.fn((code: number) => {
			reply.statusCode = code;
			return reply;
		}),
		redirect: vi.fn((_url: string) => reply),
	};
	return reply;
}

describe('OAuthSigninCallbackApiService', () => {
	function createService(opts: { enableIpRateLimit: boolean; limited: boolean }) {
		const limit = vi.fn(async (): Promise<LimitResult> => opts.limited ? exceeded : null);
		// stateは見つからない(期限切れ)ことにして、回数の確認を通った先の最初の分岐で止める
		const consumeSigninState = vi.fn(async (_state: string) => null);

		const service = new OAuthSigninCallbackApiService(
			createConfig(opts.enableIpRateLimit),
			{} as UsersRepository,
			{} as UserProfilesRepository,
			{} as UserOauthConnectionsRepository,
			{} as SigninsRepository,
			{} as IdService,
			{ limit } as unknown as RateLimiterService,
			{} as JuiceSettingsService,
			{ consumeSigninState } as unknown as OAuthLoginService,
			{} as NotificationService,
			{} as EmailService,
			{} as EmailI18nService,
			loggerService,
		);
		return { service, limit, consumeSigninState };
	}

	test('回数の上限に達しているときは429で断り、stateを消費しない', async () => {
		const { service, limit, consumeSigninState } = createService({ enableIpRateLimit: true, limited: true });
		const reply = createReply();
		await service.callback(createRequest(), reply as unknown as FastifyReply);

		expect(limit).toHaveBeenCalledTimes(1);
		expect(reply.statusCode).toBe(429);
		expect(consumeSigninState).not.toHaveBeenCalled();
		expect(reply.redirect).not.toHaveBeenCalled();
	});

	test('上限に達していなければ、stateの確認へ進む', async () => {
		const { service, limit, consumeSigninState } = createService({ enableIpRateLimit: true, limited: false });
		const reply = createReply();
		await service.callback(createRequest(), reply as unknown as FastifyReply);

		expect(limit).toHaveBeenCalledTimes(1);
		expect(consumeSigninState).toHaveBeenCalledWith('state');
		expect(reply.redirect).toHaveBeenCalledWith('https://example.com/oauth-complete?error=stateExpired');
	});

	test('IPアドレスごとの回数の制限を使わない設定のときは、数えずに進む', async () => {
		const { service, limit, consumeSigninState } = createService({ enableIpRateLimit: false, limited: true });
		const reply = createReply();
		await service.callback(createRequest(), reply as unknown as FastifyReply);

		expect(limit).not.toHaveBeenCalled();
		expect(consumeSigninState).toHaveBeenCalledWith('state');
	});
});

describe('OAuthLinkCallbackApiService', () => {
	function createService(opts: { enableIpRateLimit: boolean; limited: boolean }) {
		const limit = vi.fn(async (): Promise<LimitResult> => opts.limited ? exceeded : null);
		// stateは見つからない(期限切れ)ことにして、回数の確認を通った先の最初の分岐で止める
		const consumeLinkState = vi.fn(async (_state: string) => null);

		const service = new OAuthLinkCallbackApiService(
			createConfig(opts.enableIpRateLimit),
			{} as UserOauthConnectionsRepository,
			{} as IdService,
			{ limit } as unknown as RateLimiterService,
			{} as JuiceSettingsService,
			{ consumeLinkState } as unknown as OAuthLoginService,
			loggerService,
		);
		return { service, limit, consumeLinkState };
	}

	test('回数の上限に達しているときは429で断り、stateを消費しない', async () => {
		const { service, limit, consumeLinkState } = createService({ enableIpRateLimit: true, limited: true });
		const reply = createReply();
		await service.callback(createRequest(), reply as unknown as FastifyReply);

		expect(limit).toHaveBeenCalledTimes(1);
		expect(reply.statusCode).toBe(429);
		expect(consumeLinkState).not.toHaveBeenCalled();
		expect(reply.redirect).not.toHaveBeenCalled();
	});

	test('上限に達していなければ、stateの確認へ進む', async () => {
		const { service, limit, consumeLinkState } = createService({ enableIpRateLimit: true, limited: false });
		const reply = createReply();
		await service.callback(createRequest(), reply as unknown as FastifyReply);

		expect(limit).toHaveBeenCalledTimes(1);
		expect(consumeLinkState).toHaveBeenCalledWith('state');
		expect(reply.redirect).toHaveBeenCalledWith('https://example.com/settings/security?oauthLinkError=stateExpired');
	});

	test('IPアドレスごとの回数の制限を使わない設定のときは、数えずに進む', async () => {
		const { service, limit, consumeLinkState } = createService({ enableIpRateLimit: false, limited: true });
		const reply = createReply();
		await service.callback(createRequest(), reply as unknown as FastifyReply);

		expect(limit).not.toHaveBeenCalled();
		expect(consumeLinkState).toHaveBeenCalledWith('state');
	});
});
