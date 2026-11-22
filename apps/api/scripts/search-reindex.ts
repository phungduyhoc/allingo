/**
 * Dựng lại chỉ mục tìm kiếm (Meilisearch) từ catalog: `pnpm --filter @allingo/api search:reindex`.
 * SEARCH_PROVIDER=pg → không làm gì (PostgreSQL truy vấn trực tiếp).
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { WorkerModule } from '../src/worker/worker.module.js';
import { SearchService } from '../src/modules/catalog/index.js';

const app = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
let code = 0;
try {
  const n = await app.get(SearchService).reindexAll();
  process.stdout.write(`✔ đã index ${n} câu hỏi đã phát hành\n`);
} catch (err) {
  process.stderr.write(`✗ reindex lỗi: ${(err as Error).message}\n`);
  code = 1;
} finally {
  await app.close().catch(() => undefined);
}
// WorkerModule dựng cả worker BullMQ + cổng metrics; app.close() không giải phóng hết handle nên tiến trình treo sau khi index
// xong (chạy thử bộ VPS, A463+) → thoát chủ động theo kết quả
process.exit(code);
