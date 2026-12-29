/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

const isConcurrentIndexMigrationEnabled = process.env.MISSKEY_MIGRATION_CREATE_INDEX_CONCURRENTLY === '1';

// JUICE: 承認制の登録で、審査待ちの人(approved = false のローカルユーザー)だけが入る部分インデックス。
// admin/juice/pending-signups は、承認できる人がアプリを開くたびに呼ばれる。審査待ちが0人だと、user 表を最後まで読むことになる
export class UserPendingApprovalIndex1793534056228 {
	name = 'UserPendingApprovalIndex1793534056228';
	transaction = isConcurrentIndexMigrationEnabled ? false : undefined;

	async up(queryRunner) {
		const indexName = 'IDX_user_pending_approval';
		const definition = `ON "user" ("id") WHERE "approved" = false AND "host" IS NULL`;

		if (isConcurrentIndexMigrationEnabled) {
			const hasValidIndex = await queryRunner.query(`SELECT indisvalid FROM pg_index INNER JOIN pg_class ON pg_index.indexrelid = pg_class.oid WHERE pg_class.relname = '${indexName}'`);
			if (hasValidIndex.length === 0 || hasValidIndex[0].indisvalid !== true) {
				await queryRunner.query(`DROP INDEX IF EXISTS "${indexName}"`);
				await queryRunner.query(`CREATE INDEX CONCURRENTLY "${indexName}" ${definition}`);
			}
		} else {
			await queryRunner.query(`CREATE INDEX IF NOT EXISTS "${indexName}" ${definition}`);
		}
	}

	async down(queryRunner) {
		// JUICE: 巻き戻しはトランザクションの中で動くことがあるので、CONCURRENTLY を付けない(審査待ちの人しか入らないので、消すのはすぐ終わる)
		await queryRunner.query(`DROP INDEX IF EXISTS "public"."IDX_user_pending_approval"`);
	}
}
