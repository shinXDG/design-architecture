import { Module } from "@nestjs/common";
import { DbModule } from "./db.module";
import { WalletModule } from "./wallet/wallet.module";

@Module({
  imports: [DbModule, WalletModule],
})
export class AppModule {}
