import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { DEFAULT_QUOTES } from '../../core/services/screener.service';
import { FrameworkComponent } from './framework.component';

describe('FrameworkComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FrameworkComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('loads Cold Eye framework cards and fallback quotes', () => {
    const fixture = TestBed.createComponent(FrameworkComponent);
    fixture.detectChanges();

    const req = httpMock.expectOne('/api/quotes');
    req.error(new ProgressEvent('error'));
    fixture.detectChanges();

    expect(fixture.componentInstance.quotes().length).toBe(DEFAULT_QUOTES.length);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Five-Star Stocks Framework');
  });
});
