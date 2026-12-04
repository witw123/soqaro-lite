import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PlaylistModule } from "../playlist/playlist.module";
import { BilibiliModule } from "../providers/bilibili/bilibili.module";
import { NeteaseModule } from "../providers/netease/netease.module";
import { QqMusicModule } from "../providers/qqmusic/qqmusic.module";
import { RoomController } from "./room.controller";
import { RoomCoreModule } from "./room-core.module";
import { RoomMediaCacheService } from "./services/room-media-cache.service";

@Module({
  imports: [
    AuthModule,
    RoomCoreModule,
    PlaylistModule,
    BilibiliModule,
    NeteaseModule,
    QqMusicModule
  ],
  controllers: [RoomController],
  providers: [RoomMediaCacheService],
  exports: [RoomCoreModule, RoomMediaCacheService]
})
export class RoomModule {}
