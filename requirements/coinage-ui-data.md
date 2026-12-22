# Dane Dashboard i Add Transfer

## Wdrożony zakres

- `getBalanceForActiveAccounts(new Date())` zwraca salda aktywnych kont na dany dzień. Dashboard grupuje kwoty według `currencySymbol`. Licznik PKO+ zachowuje kolejność pierwszych dwóch kont i jest ukryty, jeśli ich waluty się różnią.
- `getAccountMonthlyStats()` dostarcza przepływy zewnętrzne, saldo i miesiąc. Wykres oraz tabela pozostają miesięczne. Średnie zachowują dotychczasowe obliczenia.
- `getRecentTransactions()` zwraca listę ostatnich edycji. Nie definiuje okresu księgowania.
- `getTodaySpendings()` korzysta z zapytania `AccountDao.getSpendingsAsOfDate`, które ogranicza konta do PLN. Kontroler zwraca techniczny rekord z identyfikatorem 0, jeśli lista jest pusta. UI pomija ten rekord.

## P1 do potwierdzenia

1. Zweryfikować kompletność stron `getAllFilteredTransfers` względem `totalCount` dla zakresu lokalnych dat z dzisiejszym dniem włącznie. Sprawdzić klasyfikację transferów własnych, zwrotów i walut względem obliczeń serwera. Alternatywą jest agregacja po stronie API. Dopiero wtedy włączyć siedem dziennych par słupków i strukturę wydatków za 30 dni. `getTotalPerCategory` przyjmuje rok, miesiąc i opcjonalnie dzień, więc pojedynczy wynik miesięczny nie pokrywa ruchomego okresu.
2. `AccountDTO` w edytorze nie zawiera salda. Dla prognozy połączyć aktualne salda według identyfikatora i waluty, potwierdzić datę wyceny dla operacji przyszłych i wstecznych oraz odświeżanie po zapisie. Pominąć edycje, zwroty, przewalutowania i brakujące dane.
