import { Global, Inject, Module, OnModuleDestroy } from '@nestjs/common';
import { Pool, types } from 'pg';

// Postgres trả bigint dưới dạng string. Số tiền ở đây luôn nhỏ hơn 2^53 nên đổi sang number cho tiện.
types.setTypeParser(20, (v) => Number(v));

export const PG_POOL = 'PG_POOL';

@Global()
@Module({
  providers: [
    {
      provide: PG_POOL,
      useFactory: () =>
        new Pool({
          connectionString:
            process.env.DATABASE_URL ?? 'postgres://wallet:wallet@localhost:5432/wallet',
        }),
    },
  ],
  exports: [PG_POOL],
})
export class DbModule implements OnModuleDestroy {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async onModuleDestroy() {
    await this.pool.end();
  }
}
