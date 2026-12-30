import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { $createParagraphNode, $createTextNode, $getRoot } from 'lexical';
import { LexicalEditorComponent } from '@npeersab/lexical-angular';
import { $createBannerNode } from './banner-node';
import { App } from './app';

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should render title', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent).toContain('Lexical Angular Editor');
  });

  it('registers the consumer-defined custom block via [config] and renders it', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const editor = fixture.debugElement.query(By.css('la-editor'))
      .componentInstance as LexicalEditorComponent;
    const controller = editor.controller;
    expect(controller).toBeDefined();

    // The banner is defined by the demo (banner-node.ts), not shipped by
    // the library — this proves the `[config].nodes` wiring end to end.
    controller!.update(() => {
      const banner = $createBannerNode('tip');
      banner.append($createParagraphNode().append($createTextNode('Custom content.')));
      $getRoot().append(banner);
    });
    await tick();

    // Renders with its data-attribute styling hook (the headless contract).
    const bannerEl = (fixture.nativeElement as HTMLElement).querySelector('[data-demo-banner]');
    expect(bannerEl).not.toBeNull();
    expect(bannerEl!.getAttribute('data-demo-banner')).toBe('tip');
    expect(bannerEl!.textContent).toContain('Custom content.');
  });
});
