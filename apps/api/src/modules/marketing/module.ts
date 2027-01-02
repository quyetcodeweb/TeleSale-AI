import { Advisor } from "./advice.js";
import { Module } from "@nestjs/common";
import { Profiles } from "./profiles.js";
import { Content, ContentGateway } from "./content.js";
import { MediaController, PrivateImages } from "./media.js";
import { Publishing } from "./publishing.js";
import { Inbox } from "./inbox.js";

@Module({
  controllers: [Advisor, Profiles, Content, MediaController, Publishing, Inbox],
  providers: [
    PrivateImages,
    { provide: ContentGateway, useValue: new ContentGateway() },
  ],
})
export class MarketingModule {}
