# Coinage — specyfikacja interfejsu Dashboard i Add Transfer

Wersja 1.1 · 21.12.2026 · [Xtry333/Coinage](https://github.com/Xtry333/Coinage) · baza analizy `master`

**Cel.** Przenieść wygląd i interakcje z drugiej wersji `coinage-demo.html` do istniejącej aplikacji Angular. Użytkownik może zmieniać tryb motywu w czasie wypełniania formularza, sprawdzić kwotę i zapisać transfer dotychczasową ścieżką Coinage.

**Priorytet P0** obejmuje powłokę, wybór Light / Auto / Dark, dashboard na dostępnych danych, pełny formularz i zgodność z modalem. **P1** obejmuje dokładne zakresy 7 i 30 dni oraz prognozę salda tam, gdzie brakuje potwierdzonych danych. P0 można wdrożyć niezależnie.

## 1. Granice zmian

- Zachować bieżące trasy, uprawnienia, nawigację, API, obliczenia, walidację, lokalizację i obsługę błędów. W razie konfliktu reguły biznesowe projektu mają pierwszeństwo przed prototypem.
- Zachować wszystkie pozycje menu i istniejące akcje, także niewidoczne w demie. Widoki poza zakresem korzystają ze wspólnych kolorów i kontrolek. Pełna przebudowa ich układu jest poza P0.
- Z prototypu pominąć przykładowe konta, awatar Xtry, numer karty, etykietę Demo, Reset demo, Load sample receipt i lokalną bazę transferów. Dane przykładowe dopuszczać wyłącznie w testach.
- Zachować istniejące biblioteki i strukturę modułów. Baza projektu to Angular 22, Nx, Tailwind CSS 4, ng-select, ng2-charts i Chart.js. Bez wymiany biblioteki formularzy czy wykresów.

## 2. Mapa zmian w repozytorium

Ścieżki względem [packages/coinage-webapp/src](https://github.com/Xtry333/Coinage/tree/master/packages/coinage-webapp/src). Nazwy nowych plików są propozycją.

| Miejsce | Odpowiedzialność |
|---|---|
| `styles.css` | Zachować importy Tailwind, `@source`, plugin forms i obecną skalę primary. Dodać tokeny semantyczne, wspólne powierzchnie, focus oraz style ng-select. |
| `index.html` | Ustalenie motywu przed pierwszym renderem, zgodnie z polityką CSP aplikacji. |
| `app/core/appearance.service.ts` (nowy) | Jedno źródło stanu wyboru motywu, zapis preferencji, synchronizacja klas i informacja o aktywnej palecie wykresów. |
| `app/app.component.html` i komponenty `app-top-nav-bar`, `app-sidebar-nav` | Układ, tło, menu, selektor motywu i akcja dodawania. Zachować router outlet, trinket, spinner i powiadomienia. |
| `app/app-routing/app-routes.ts` | Korzystać z `CoinageRoutes` i istniejącego mechanizmu nawigacji. |
| `app/pages/dashboard/` | Układ paneli, `app-dashboard-counters`, `app-chart`, `app-transfers-table`, obsługa odświeżania. |
| `app/create-edit-transfer/create-edit-transfer.component.{html,css,ts}` | Rozmieszczenie pól, stan podsumowania i akcji. Zachować `CreateEditTransferComponent`. |
| `app/create-edit-transfer/item-shopping-list/` | Układ pozycji, stan pusty, błędy i obsługa klawiaturą. |
| `app/create-edit-transfer/transfer-draft.ts`, `transfer-creation.service.ts` w tym katalogu | Istniejąca logika tworzenia i sumowania. Nie kopiować obliczeń do komponentów wizualnych. |
| `app/create-edit-transfer/quick-add-transfer/` | Test regresji skróconej ścieżki z produktu. Zachować jej wartości początkowe i reguły. |

## 3. Motyw i preferencje

Jedyną kontrolką wyglądu jest **Light / Auto / Dark** w nagłówku przed akcją **Add Transfer**. Ta reguła zastępuje sposób wyboru motywu z demo HTML. Liquid Glass jest stałym elementem obu palet. Nie udostępniać osobnego ustawienia szkła ani suwaka przezroczystości.

| Wybór | Wartość zapisana | Jasny system | Ciemny system |
|---|---|---|---|
| Light | `light` | Jasna paleta | Jasna paleta |
| Auto (domyślny) | `auto` | Jasna paleta | Ciemna paleta |
| Dark | `dark` | Ciemna paleta | Ciemna paleta |

### Kontrolka i stan

- Jeden segmentowy wybór z trzema natywnymi polami radio o wspólnej nazwie i legendzie **Theme**. Kolejność Light, Auto, Dark. Ikony słońca, monitora i księżyca są dekoracyjne. Zawsze zaznaczona jest dokładnie jedna opcja. Tab wchodzi do grupy, strzałki zmieniają wybór. Wyróżnić zaznaczenie i fokus niezależnie od koloru.
- W widoku kompaktowym zachować dostępne nazwy opcji. Przy braku miejsca użyć jednego pola select zamiast grupy, z tymi samymi opcjami i wspólnym stanem. Nie renderować dwóch aktywnych kontrolek.
- Jedyny klucz preferencji motywu w localStorage to `coinage-theme`. Zapisywać wybrany tryb, w tym dosłowne `auto`. Ignorować klucze poprzedniego prototypu. Brak wartości, błędna wartość lub niedostępna pamięć przy starcie oznaczają Auto. Gdy zapis się nie powiedzie, wybór obowiązuje do końca działania aplikacji w tej karcie.

### Inicjalizacja i zmiany w trakcie pracy

```ts
type ThemeMode = 'light' | 'auto' | 'dark';
type Palette = 'light' | 'dark';

function resolveTheme(mode: ThemeMode, systemDark: boolean): Palette {
  return mode === 'auto' ? (systemDark ? 'dark' : 'light') : mode;
}
```

1. Przed pierwszym malowaniem odczytać i zweryfikować preferencję. Użyć `window.matchMedia('(prefers-color-scheme: dark)').matches`. Gdy API jest niedostępne, przyjąć `systemDark = false`. Jawny Dark nadal działa. Poza przeglądarką chronić dostęp do DOM i storage.
2. Ustawić `document.documentElement.classList.toggle('dark', palette === 'dark')`. Nie zmieniać innych klas. CSS i wariant Tailwind `dark:` korzystają z tej samej klasy. Serwis Angular ma odtworzyć stan inicjalizacji bez migotania.
3. Serwis przechowuje wybrany tryb i stan systemu jako sygnały, a aktywną paletę wylicza przez `computed`. W Auto obserwować zdarzenie `change` z MediaQueryList. Aktualizować kolory bez przeładowania, pozostawiając zaznaczone Auto. Przy wyjściu z Auto odłączyć obserwator, a po powrocie odczytać bieżący stan systemu. Usunąć obserwator także przy zniszczeniu serwisu.
4. Odświeżać kolory Chart.js po zmianie efektywnej palety i zastosowaniu klasy na korzeniu. Zmiana trybu bez zmiany palety aktualizuje tylko preferencję i kontrolkę.
5. Zmiana ręczna i systemowa zachowują trasę, fokus, otwarte modale, walidację i niezapisane pola. Nie pobierać ponownie danych finansowych.
6. Przy `prefers-reduced-transparency: reduce` lub braku obsługi filtra zastosować pełne powierzchnie odpowiedniej palety i pominąć dekorację tła. Jest to automatyczne dostosowanie renderowania, bez zmiany trybu.

## 4. Parametry wizualne

Poniższy fragment to punkt wyjścia dla globalnego arkusza po istniejących importach. Prefiks `cg` izoluje nowe tokeny. W komponentach używać semantycznych nazw zamiast stałych klas typu `bg-white` i `text-gray-900`.

```css
@custom-variant dark (&:where(.dark, .dark *));
:root {
  color-scheme: light;
  --cg-bg: #f4f5f7;
  --cg-panel: #fff;
  --cg-field: #fff;
  --cg-ink: #131b2b;
  --cg-muted: #596579;
  --cg-line: #e6e9ef;
  --cg-action: #245ce6;
  --cg-positive: #1d54ce;
  --cg-negative: #c92d45;
  --cg-income: #3877ef;
  --cg-expense: #f05265;
  --cg-pane: #ffffffbf;
  --cg-edge: #fff;
  --cg-reflex: #ffffff82;
  --cg-shadow: #263f801a;
  --cg-gap: 16px;
  --cg-pad: 22px;
}
html.dark {
  color-scheme: dark;
  --cg-bg: #090f1d;
  --cg-panel: #151d2e;
  --cg-field: #101726;
  --cg-ink: #f4f7ff;
  --cg-muted: #bcc7df;
  --cg-line: #c8daff26;
  --cg-action: #2a60e8;
  --cg-positive: #90c2ff;
  --cg-negative: #ff95a6;
  --cg-income: #568fff;
  --cg-expense: #ff637e;
  --cg-pane: #121d36a8;
  --cg-edge: #ffffff47;
  --cg-reflex: #aacaff29;
  --cg-shadow: #0003;
}
@theme inline {
  --color-surface: var(--cg-panel);
  --color-content: var(--cg-ink);
  --color-action: var(--cg-action);
}
.cg-panel {
  min-width: 0;
  padding: var(--cg-pad);
  color: var(--cg-ink);
  background: var(--cg-panel);
  border: 1px solid var(--cg-line);
  border-radius: 15px;
  box-shadow: 0 2px 4px #17294b04;
}
@supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .cg-panel {
    border-radius: 22px;
    background: linear-gradient(134deg,var(--cg-reflex),transparent 30%,
                transparent 76%,#ffffff08),var(--cg-pane);
    border-top-color: var(--cg-edge);
    border-left-color: var(--cg-edge);
    -webkit-backdrop-filter: blur(30px) saturate(145%);
    backdrop-filter: blur(30px) saturate(145%);
    box-shadow: inset 0 1px 1px #ffffff12, inset 0 -1px 1px #cddfff14,
                0 12px 32px var(--cg-shadow);
  }
}
@media (prefers-reduced-transparency: reduce) {
  .cg-panel {
    background: var(--cg-panel);
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
}
@media (max-width: 1190px) { :root { --cg-pad: 18px; } }
@media (max-width: 720px) { :root { --cg-pad: 16px; --cg-gap: 12px; } }
```

- **Typografia.** DM Sans 400 i 700, lokalne pliki WOFF2 z licencją OFL i fallback systemowy. Tekst 14 px przy interlinii 1,45. Nagłówek strony 29 px na desktopie, 21 px na telefonie. Nagłówki kart 17 px, etykiety 13 px, podpisy 12 px. Saldo `clamp(28px, 2.5vw, 39px)`. Kwoty z cyframi tabelarycznymi i nierozdzielającym odstępem przed walutą.
- **Rytm.** Wewnątrz pola 6–8 px, między powiązanymi elementami 12 px, między sąsiednimi panelami zawsze `var(--cg-gap)`. Wysokość rzędów wynika z treści. Nie przywracać stałej wysokości środkowego rzędu ze starego mockupu.
- **Kontrolki.** Pola o promieniu 8 px, minimalnej wysokości 44 px i wewnętrznym odstępie 12 px. Tekst wpisywany na telefonie 16 px. Przycisk główny ma biały tekst, pozostałe korzystają z tokenów powierzchni. W szkle promień głównej akcji 24 px. Ikony konturowe 18–20 px.
- **Znaczenie koloru.** Niebieski oznacza wpływ, zaznaczenie lub akcję. Czerwony oznacza wydatek, usuwanie lub błąd. Wartość i kierunek transakcji odróżniać też znakiem i opisem. Wewnętrzny transfer prezentować neutralnie.

### Warstwy Liquid Glass

Tło umieścić raz za powłoką jako dekorację `position: fixed; inset: 0; pointer-events: none` z `aria-hidden="true"`. Wykorzystać ścieżki SVG z `#ambient` w demie lub odpowiednik z załącznika A. Tło nie może zwiększać szerokości dokumentu.

| Warstwa | Jasna | Ciemna |
|---|---|---|
| Baza tła | `#e4ecfc` | `#060d20` |
| Niebieska poświata | `#a7c7ff` przy 18% 0%, zanik 58% | `#143c87` przy 24% −8%, zanik 55% |
| Czerwona poświata | `#ffb7c8` przy 98% 90%, zanik 56% | `#631c42` przy 102% 80%, zanik 55% |
| Krycie SVG | 0,42 | 0,73 |
| Modal i menu mobilne | `#fffffff2` | `#0f1932ed` |

Stosować filtr na powierzchniach paneli, menu i selektorze motywu. Wiersze tabeli, ikony i każde pojedyncze pole nie potrzebują osobnego rozmycia. Pola i listy wyboru powinny mieć wystarczająco kryjące tło. Dla ng-select sprawdzić także panel renderowany pod `body`, wyszukiwanie, wybrany element, podświetlenie, brak wyników i disabled. Zapobiec obcięciu menu przez `overflow` lub kontekst nakładania utworzony przez filtr.

Karta wyróżnionego konta ma gradient 126° od `#122d87` przez `#2d63fa` do `#143cbb` i subtelne koncentryczne linie po prawej. Opcjonalny refleks śledzi kursor tylko na urządzeniach z precyzyjnym wskaźnikiem bez ograniczenia ruchu. Nie wymuszać ciągłego renderowania przy bezczynności.

## 5. Układ i nawigacja

| Szerokość CSS | Nawigacja | Treść |
|---|---|---|
| ≥1191 px | Sticky sidebar 224 px, logo Coinage, etykiety | Maks. 1700 px z menu. Siatka `minmax(0,2.2fr) minmax(300px,1fr)`. |
| 981–1190 px | Pasek ikon 76 px, nazwy dostępne i podpowiedzi | `minmax(0,1fr) 296px`. |
| 721–980 px | Pasek ikon, segmenty motywu jako ikony | Jedna kolumna paneli. Dwie kolumny pól, jeśli pozwala szerokość kontenera. |
| ≤720 px | Przycisk menu i wysuwany panel | Jedna kolumna, 12 px marginesu, nagłówek min. 64 px. |
| ≤500 px | Add Transfer jako ikona z nazwą dostępną | W nagłówku zachować jeden kompaktowy wybór motywu. Do 390 px statystyki jako trzy osobne wiersze. |

Na desktopie nagłówek ma min. 80 px. Zachować istniejące akcje paska, a przy braku miejsca przenieść drugorzędne do menu. Aktywna trasa wyróżniona i oznaczona `aria-current="page"`. Kliknięcie **Add Transfer** prowadzi do `CoinageRoutes.CreateTransferPage` (`/transfer/add`). Na stronie dodawania ukryć powtórzoną akcję. Zachować osobną ścieżkę `/transfer/create` dla wielu transferów.

Menu mobilne zamyka się po wyborze trasy, kliknięciu tła lub Escape. Przy otwarciu przenieść fokus do menu, przy zamknięciu bez nawigacji oddać go przyciskowi. Użyć jednej zmiennej wysokości nagłówka dla panelu i nakładki zamiast niezależnych przesunięć.

## 6. Dashboard — /dashboard

**Desktop.** Lewa kolumna zawiera saldo, wykres i trzy statystyki w jednym panelu, niżej ostatnie transfery. Prawa zawiera konta i strukturę wydatków. Na telefonie kolejność to saldo, ostatnie transfery, konta, wydatki. Każdy widget ma osobny stan ładowania, błędu i braku danych.

| Panel | Źródło i reguły |
|---|---|
| Total balance | Użyć `getBalanceForActiveAccounts(new Date())` i istniejących reguł salda. Przy różnych walutach korzystać z wartości przeliczonych przez aplikację lub rozdzielić wyniki według waluty. |
| Przepływy | P0 wykorzystuje `getAccountMonthlyStats()`, prawidłowe etykiety miesięcy i dotychczasowe statystyki. Zachować dostęp do liczników oraz średnich. |
| Recently Edited Transfers | `getRecentTransactions()` i `app-transfers-table`. Zachować porządek ostatniej edycji. Nazwa, data, konto, kategoria i kwota. Szczegóły przez `/transfer/details/:id`, pełna lista przez `/transfers`. |
| Accounts | Pierwsze wyróżnione konto według konfiguracji lub kolejności projektu, pozostałe jako lista. Nazwa, waluta i saldo. Nie generować fikcyjnych danych karty płatniczej. |
| Spending | P1. Skumulowany pasek i legenda według kategorii, malejąco po kwocie. Wyliczać z całego okresu. Przy zerowej sumie pokazać stan pusty. |

**P1 — zgodność z zakresem demo.** Potwierdzić dostępność pełnego zbioru danych lub agregatów dla ostatnich 7 i 30 lokalnych dni, łącznie z dzisiaj. Wykres prezentuje siedem kolejnych dni z zerami dla potwierdzonych pustych dni. Dwa słupki dziennie, legenda, dokładne kwoty po wskazaniu, dotyku lub z dostępnej tabeli. Pod wykresem wpływy, wydatki i różnica dla tego samego zakresu. Wykluczyć przepływy między własnymi kontami z sum przychodów i kosztów. Zwroty rozliczać według reguł Coinage. Nie estymować zakresów z miesięcy ani z ostatnich edycji. Gdy API nie wystarcza, pozostawić uczciwie opisany wariant P0 i wydzielić zadanie dotyczące danych.

Przy zmianie motywu zaktualizować w Chart.js kolory serii, osi, siatki, legendy i tooltipów z rozwiązanych wartości CSS. Przerysować wykres bez animacji i bez utraty ustawień użytkownika. Zachować istniejące odświeżanie co 10 s i po odzyskaniu fokusu bez dodawania kolejnego timera. Gdy pobieranie się nie uda, ostatnie poprawne dane oznaczyć jako nieaktualne. Brak danych nie jest saldem 0 zł.

## 7. Add Transfer — /transfer/add

### Rozmieszczenie i kontrakt pól

Po lewej **Transfer details** oraz **Transfer items**. Po prawej **Summary** z kwotą, kontami i przyciskami zapisu. Panel podsumowania pozostaje widoczny podczas przewijania, o ile mieści się w oknie. Uwzględnić wysokość przyklejonego nagłówka i 16 px odstępu. Dla małych wysokości i układu jednokolumnowego przywrócić naturalny przepływ. W modalu dobierać układ według dostępnej szerokości samego edytora, np. przez container queries.

| Rząd | Pole po lewej | Pole po prawej | Zachowanie |
|---|---|---|---|
| 1 | Name | Date | Zachować wartości początkowe i lokalną datę bez przesunięcia UTC. |
| 2 | Origin Account | Target Account | Zmiana źródła odświeża cele i symbol waluty. Zachować listę dozwolonych celów z komponentu. |
| 3 | Contractor | Category | Zachować wyszukiwanie, identyfikatory i wymagania obecnego formularza. |
| 4 | Direct tags | Na całą szerokość | Edytowalne tagi bezpośrednie. Poniżej osobno All effective tags według aktualnych zasad. |
| 5 | Description | Na całą szerokość | Wielowierszowe pole z zachowaniem treści przy przełączaniu wyglądu. |

- Cel **Contractor** zachowuje istniejące mapowanie `contractorTarget` na `targetAccountId: null`. Nie wysyłać etykiety UI jako identyfikatora. Przy przelewie między kontami pokazać obie nazwy i waluty. Zmiana celu nie może bez ostrzeżenia usuwać wpisanych pozycji.
- Wymagalność i widoczność pól wynikają z obecnej logiki trybu. Nie przenosić uproszczeń demo dotyczących dodatniej kwoty, zakazu przyszłych dat, ukrycia kategorii lub obowiązkowego kontrahenta we wszystkich przypadkach.
- Zostawić po jednym powiązanym z modelem polu dla każdej wartości. W szczególności po przeniesieniu kwoty do Summary zachować rejestrację kontrolki w formularzu, wysyłanie Enterem i istniejące walidatory.

### Transfer items

1. Stan pusty pokazuje **No items added yet** i **Add Itemized Details**. Po otwarciu listy przenieść fokus do wyboru produktu. Kolejne wiersze dodawać przez **Add item**.
2. Zachować `app-item-shopping-list`, wyszukiwanie produktów, opakowania, jednostki, ceny, rabaty, zwroty i powiązania w zakresie obsługiwanym przez projekt. Pokazać nazwę, ilość, cenę jednostkową, wartość i usuwanie. Kontrolki specyficzne dla pozycji zachować w wierszu lub jego rozwinięciu.
3. Na telefonie nazwa zajmuje cały pierwszy wiersz. Pozostałe pola mogą przechodzić do kolejnych rzędów. Długie nazwy, komunikaty i kwoty nie mogą zasłaniać akcji.
4. Po usunięciu przenieść fokus do sąsiedniej pozycji lub przycisku dodawania. Po usunięciu ostatniej pozycji przywrócić właściwy stan ręczny według komponentu. Nie pozostawiać kwoty tylko do odczytu bez możliwości jej zmiany.
5. Zachować stany sprawdzania produktów powiązanych, błąd i **Retry**. Nie dopuścić do zapisu niekompletnego zestawu. Ponowienie nie może duplikować wierszy.

### Summary i zapis

- Widoczna kwota **Transfer amount** z walutą konta źródłowego. Zachować dyrektywę liczbową Coinage, przecinek i kropkę, maksymalnie dwie cyfry ułamkowe dla kwot zgodnie z walidatorem. Nie wprowadzać niezależnego parsera w szablonie.
- **Auto-update from items** korzysta z istniejących `autoUpdatesAmount`, `transferAmount` i `changeAutoUpdateAmount`. W trybie automatycznym podsumowanie odpowiada sumie ze znakami. W ręcznym zmiana ceny nie nadpisuje kwoty wpisanej przez użytkownika. Pokazać także sumę pozycji, gdy różni się od kwoty. Zachować warunki wysyłania `amountMode` dla pozycji z ID i nowych produktów.
- Kwota zero podlega obecnym regułom. Nie wprowadzać globalnego minimum 0,01. Zakup z niedozwolonym ujemnym podsumowaniem wymaga poprawy lub właściwej obsługi zwrotu. Nie zamieniać automatycznie znaku.
- **From / To** odzwierciedlają aktualny wybór. P1 **Balance after transfer** dotyczy nowego transferu, jeśli dostępne jest wiarygodne saldo w tej samej walucie. Dla standardowego wydatku odjąć kwotę od źródła. Dla przelewu w tej samej walucie dodać ją do celu. Przy przewalutowaniu, zwrocie, edycji lub nieznanym saldzie bez właściwej kalkulacji pokazać „—” z wyjaśnieniem albo ukryć prognozę. Nie stosować prostego odejmowania drugi raz przy edycji.
- **Create Transfer**, **Save Changes** i **Save duplicate** zachowują dotychczasowe ścieżki. Po zatwierdzeniu wyświetlić stan zapisu, zabezpieczyć przed wielokrotnym wysłaniem. Błąd ma zachować szkic, wyświetlić komunikat i umożliwić ponowienie. Sukces uruchamia istniejącą nawigację lub zdarzenie komponentu osadzonego.
- W `app-modal` zachować `embedded=true`, `redirectAfterSave=false` i `saveSuccess` zamykający okno oraz wywołujący `forceDashboardRefresh()`. Zapis nie może dwukrotnie modyfikować salda. **Cancel** działa według obecnego kontekstu i nie zapisuje danych.

## 8. Dostępność i odporność układu

- Cel odbioru to WCAG 2.2 AA. Sprawdzić kontrast zwykłego tekstu co najmniej 4,5:1, dużego tekstu i istotnych elementów sterowania co najmniej 3:1. Przy szkle mierzyć finalnie złożony kolor nad jasnym i ciemnym fragmentem tła. W razie potrzeby zwiększyć krycie panelu lub zmienić token.
- Widoczny `:focus-visible`, obsługa klawiaturą, etykiety powiązane z polami, komunikaty przez `aria-describedby` i `aria-invalid`. Błąd zapisu ogłosić raz. Zapewnić powrót fokusu z modalu i brak pułapki w listach wyboru.
- Przy powiększeniu 200% formularz pozostaje dostępny. Brak przewijania całej strony w poziomie od 320 px. Złożona tabela może mieć własny przewijany region z nazwą. Nie ucinać istotnych kwot. Nie opierać układu pól na szerokości przykładowego tekstu.
- Zmiana wyglądu nie dodaje listenerów przy każdej nawigacji. Usunąć subskrypcje, obserwatory i timery przy niszczeniu komponentu. Przy `prefers-reduced-motion: reduce` wyłączyć dekoracyjne przejścia i śledzenie wskaźnika.

## 9. Plan wdrożenia i weryfikacja

| Etap | Zmiana | Warunek zakończenia |
|---|---|---|
| 1 | Tokeny, inicjalizacja, serwis i selektor motywu | Wszystkie trzy tryby działają. Przy dostępnym storage wybór przetrwa odświeżenie. |
| 2 | Powłoka, wspólne kontrolki, ng-select i modal | Istniejące trasy pozostają osiągalne. Menu, fokus i nakładki działają na telefonie. |
| 3 | Dashboard P0 | Dane i kolejność odpowiadają wersji przed zmianą. Zmiana kolorów nie wywołuje nowego pobrania. |
| 4 | Add Transfer, edycja i tryb osadzony | Porównać żądania API przed i po dla identycznych danych testowych. Przechodzą testy regresji poniżej. |
| 5 | P1 | Udokumentować dostępne źródła agregatów i prognoz. Włączyć wyłącznie funkcje z kompletnymi danymi. |

### Scenariusze akceptacyjne

| ID | Próba | Oczekiwany wynik |
|---|---|---|
| UI-01 | Pusty lub błędny storage, wybór każdej opcji i odświeżenie | Początkowo Auto. Po zapisie wraca wybrany tryb bez błysku innej palety. |
| UI-02 | Zablokowany storage, brak blur, ograniczenie ruchu i przezroczystości | Formularz działa, powierzchnie są czytelne, brak błędów w konsoli. |
| UI-03 | 320, 390, 720, 721, 980, 981, 1190, 1191, 1440 i 1920 px | Brak kolizji, prawidłowe przełączenia siatki, dostępny zapis i menu. |
| UI-04 | Zmiana wyglądu przy otwartym edytorze z błędem i pozycjami | Dane, walidacja, stan dirty i pozycje zostają zachowane. |
| UI-05 | W Auto zmienić system z jasnego na ciemny i z powrotem | Wykresy, modal i pola zmieniają paletę. Zaznaczenie i zapis pozostają Auto. |
| UI-06 | W Light i Dark zmienić motyw systemu, następnie wrócić do Auto | Ręczny wybór pozostaje stabilny. Po powrocie Auto natychmiast odczytuje aktualny motyw systemu. |
| UI-07 | Obsłużyć wybór klawiaturą na komputerze i telefonie | Jeden selektor, trzy dostępne opcje, brak osobnej kontrolki Liquid Glass. |
| DB-01 | Brak kont, niepełne dane, błąd sieci i ponowienie | Czytelne stany, bez fałszywych zer i podwójnego pobrania. |
| DB-02 | Przelew 100 PLN między dwoma własnymi kontami PLN | Salda zmieniają się o −100 i +100. Łączna wartość bez zmian. P1 nie zalicza transferu do wydatków. |
| DB-03 | Konto PLN i EUR bez dostępnej wyceny | Brak prostej sumy kwot w różnych walutach. |
| AT-01 | 2 × 3,49 + 1 × 5.99 + 1 × 24,90, następnie 3 sztuki pierwszej pozycji | Automatycznie 37,87 zł, następnie 41,36 zł. |
| AT-02 | Wyłączyć auto, wpisać 40,00, zmienić cenę, włączyć auto | Kwota ręczna pozostaje 40,00 do ponownego włączenia. Potem aktualna suma. |
| AT-03 | Sprawdzić 0, kwotę ujemną, zwrot, brak ceny i niepełny produkt | Wyniki walidacji zgodne z obecnym edytorem. Nieprawidłowy zapis nie wysyła żądania. |
| AT-04 | Zmiana źródła, wybór Contractor, zapis i sprawdzenie payloadu | Właściwa waluta, lista celów i wartość null dla celu kontrahenta. |
| AT-05 | Podwójne kliknięcie zapisu, błąd API i retry | Jedna operacja w toku. Szkic przetrwa błąd, po ponowieniu jeden zapis. |
| AT-06 | Nowy transfer, edycja, duplikacja, modal i Quick Add z produktu | Właściwy tryb, wstępne dane, akcje i nawigacja. Modal odświeża dashboard po sukcesie. |
| AT-07 | Reguła powiązanych produktów, błąd pobrania i retry | Stan widoczny w obu motywach, zachowana liczba pozycji, brak duplikacji. |
| AT-08 | Klawiatura, długie nazwy i tagi, 30 pozycji, 200% zoom | Wszystkie pola i przyciski osiągalne, panel nie zasłania fokusu. |

### Polecenia z katalogu głównego

```bash
yarn nx show project coinage-webapp
yarn nx run coinage-webapp:typecheck
yarn nx test coinage-webapp
yarn nx build coinage-webapp --configuration=production
yarn nx e2e coinage-webapp-e2e
```

Uruchomić E2E na izolowanych danych testowych zgodnie z konfiguracją projektu. Do przeglądu zmian dołączyć wyniki poleceń, zrzuty Dashboard i Add Transfer w Light i Dark dla 390 i 1440 px oraz wynik testu Auto dla obu ustawień systemowych, przypadek z otwartym modalem oraz listę ewentualnych braków P1. Powyższa lista opisuje weryfikację przyszłej implementacji.

## Załącznik A. Dekoracja tła

Poniższy SVG można zapisać jako lokalny zasób i rozciągnąć na całą warstwę tła. Krycie stosować tylko do SVG, niezależnie od poświat. Przy automatycznym ograniczeniu przezroczystości pominąć tę warstwę.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 960" preserveAspectRatio="none">
<defs>
<linearGradient id="ocean" x1="0" x2="0.5" y2="1"><stop stop-color="#3782ff" stop-opacity="0"/><stop offset=".63" stop-color="#164dff" stop-opacity=".85"/><stop offset=".9" stop-color="#70baff"/><stop offset="1" stop-color="#2a71ff" stop-opacity=".2"/></linearGradient>
<linearGradient id="ruby" x1=".2" y1=".1" x2=".8" y2="1"><stop stop-color="#fd3463" stop-opacity=".12"/><stop offset=".48" stop-color="#ff4f72"/><stop offset="1" stop-color="#ac122f" stop-opacity="0"/></linearGradient>
</defs>
<path fill="url(#ocean)" d="M-50 210C450 0 510 840 1120 -110L620 -90C420 590 120 18 -50 210"/>
<path fill="url(#ocean)" d="M-20 830C400 780 820 145 1480 360C600 214 540 1050 -30 1050Z"/>
<path fill="url(#ruby)" d="M1460 80C1120 480 1440 630 510 1030L1460 1020Z"/>
<path fill="url(#ruby)" opacity=".6" d="M1460 220C1180 750 850 540 680 980H910C1120 540 1460 620 1460 220"/>
</svg>
```
