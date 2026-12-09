import { Module } from '@nestjs/common';
import { GastroController } from './gastro.controller';
import { GastroService } from './gastro.service';
import { PrismaModule } from '../../database/prisma.module';
import { WebsocketModule } from '../../websockets/websocket.module';
import { AiModule } from '../ai/ai.module';

@Module({ imports: [PrismaModule, WebsocketModule, AiModule], controllers: [GastroController], providers: [GastroService] })
export class GastroModule {}
