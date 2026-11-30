// The configuration a new Angular application has: no zone. The provider is
// explicit because it is only the default from Angular 22 on, and the peer range
// starts at 20 - without it that leg fails with NG0908.
import { NgModule, provideZonelessChangeDetection } from '@angular/core';
import { getTestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';

// An NgModule is how `initTestEnvironment` accepts providers.
@NgModule({ providers: [provideZonelessChangeDetection()] })
class ZonelessTestingModule {}

getTestBed().initTestEnvironment(
  [BrowserTestingModule, ZonelessTestingModule],
  platformBrowserTesting(),
);
