import { Module } from '@nestjs/common';
import { DbModule } from './db.module';
import { WalletsController } from './wallets.controller';
import { TransfersController } from './transfers.controller';

@Module({
  imports: [DbModule],
  controllers: [WalletsController, TransfersController],
})
export class AppModule {}
