import 'reflect-metadata';

// Nạp biến môi trường từ .env (Node >= 20.12 có sẵn, không cần dotenv)
try {
  process.loadEnvFile();
} catch {
  // Không có .env thì dùng giá trị mặc định
}
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
  console.log(`Ví điện tử mini đang chạy ở http://localhost:${port}`);
}
bootstrap();
