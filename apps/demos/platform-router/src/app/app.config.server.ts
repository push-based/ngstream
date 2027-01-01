import { HttpBackend } from '@angular/common/http';
import { type ApplicationConfig, mergeApplicationConfig } from '@angular/core';
import { provideServerRendering } from '@angular/platform-server';
import { ServerBackend } from './api';
import { appConfig } from './app.config';

const serverConfig: ApplicationConfig = {
  providers: [
    provideServerRendering(),
    { provide: HttpBackend, useFactory: () => new ServerBackend() },
  ],
};

export const config = mergeApplicationConfig(appConfig, serverConfig);
