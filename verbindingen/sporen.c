/* Reads the public OpenStreetMap GPS archive (planet.openstreetmap.org/gps, unpacked tar on standard input) and keeps only one thing:
   which squares of 1/2000 degree were crossed at cycling speed. No names, no times, no separate tracks.
     cc -O2 -o sporen sporen.c -lm && xz -dc gpx-planet-2013-04-09.tar.xz | ./sporen vakken.bin
   A track counts when its median moving speed is 9 to 32 km/h and nine tenths of it stays under 45 km/h. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include <math.h>
#define BITS 27
static uint64_t *H; static uint64_t used, segs, cyc, pts;
static void put(double la, double lo) { uint64_t k = ((uint64_t)((la + 90) * 2000) << 20 | (uint64_t)((lo + 180) * 2000)) + 1, h = (k * 0x9E3779B97F4A7C15ull) >> (64 - BITS); while (H[h] && H[h] != k) h = (h + 1) & ((1ull << BITS) - 1); if (!H[h]) { if (used > (1ull << BITS) * 9 / 10) return; H[h] = k; used++; } }
typedef struct { double la, lo, t; } P; static P *S; static float *V; static size_t n, cap;
static int cmp(const void *a, const void *b) { float x = *(float *)a, y = *(float *)b; return (x > y) - (x < y); }
static double dist(P a, P b) { double k = cos((a.la + b.la) * .00872664626), x = (b.lo - a.lo) * k, y = b.la - a.la; return 111320 * sqrt(x * x + y * y); }
static void end(void) {
  size_t m = 0; if (n > 9) { segs++; for (size_t i = 1; i < n; i++) { double dt = S[i].t - S[i - 1].t; if (S[i].t > 0 && S[i - 1].t > 0 && dt > 0 && dt <= 60) { double v = dist(S[i - 1], S[i]) / dt * 3.6; if (v > 2) V[m++] = v; } }
    if (m > 9) { qsort(V, m, sizeof *V, cmp); if (V[m / 2] >= 9 && V[m / 2] <= 32 && V[m * 9 / 10] <= 45) { cyc++; put(S[0].la, S[0].lo); for (size_t i = 1; i < n; i++) { double d = dist(S[i - 1], S[i]); int s = d < 400 ? (int)(d / 20) + 1 : 1; for (int q = 1; q <= s; q++) put(S[i - 1].la + (S[i].la - S[i - 1].la) * q / s, S[i - 1].lo + (S[i].lo - S[i - 1].lo) * q / s); } } } }
  n = 0; }
static double stamp(const char *s) { int y = atoi(s), mo = atoi(s + 5), d = atoi(s + 8), h = atoi(s + 11), mi = atoi(s + 14); double c = atof(s + 17); if (y < 1990) return 0; y -= mo <= 2; int era = y / 400, yoe = y - era * 400, doy = (153 * (mo + (mo > 2 ? -3 : 9)) + 2) / 5 + d - 1; return (era * 146097. + yoe * 365 + yoe / 4 - yoe / 100 + doy) * 86400 + h * 3600 + mi * 60 + c; }
int main(int c, char **v) {
  H = calloc(1ull << BITS, 8); cap = 1 << 20; S = malloc(cap * sizeof *S); V = malloc(cap * sizeof *V); static char b[(1 << 22) + 1]; size_t keep = 0, r;
  while ((r = fread(b + keep, 1, (1 << 22) - keep, stdin)) > 0) {
    size_t len = keep + r; for (size_t i = 0; i < len; i++) if (!b[i]) b[i] = ' '; b[len] = 0; char *p = b, *lim = len > 400 ? b + len - 400 : b;
    while ((p = memchr(p, '<', b + len - p)) && p < lim) {
      if (!strncmp(p, "<trkpt", 6)) { char *e = memchr(p, '>', 300), *a = strstr(p, "lat=\""), *o = strstr(p, "lon=\""); if (e && a && o && a < e && o < e) { if (n == cap) { cap *= 2; S = realloc(S, cap * sizeof *S); V = realloc(V, cap * sizeof *V); } double la = strtod(a + 5, 0), lo = strtod(o + 5, 0); if (la > -90 && la < 90 && lo >= -180 && lo < 180) { S[n++] = (P){la, lo, 0}; pts++; } } }
      else if (!strncmp(p, "<time>", 6) && n) S[n - 1].t = stamp(p + 6);
      else if (!strncmp(p, "</trkseg", 8) || !strncmp(p, "<trkseg", 7) || !strncmp(p, "<gpx ", 5)) end();
      p++; }
    if (!p) p = b + len;
    keep = b + len - p; memmove(b, p, keep);
    static uint64_t g; g += r; if (g / 10000000000ull != (g - r) / 10000000000ull) { fprintf(stderr, "%llu GB, %llu points, %llu tracks, %llu by bike, %llu squares\n", (unsigned long long)(g / 1000000000), (unsigned long long)pts, (unsigned long long)segs, (unsigned long long)cyc, (unsigned long long)used); }
  }
  end(); FILE *f = fopen(v[1], "wb"); for (uint64_t i = 0; i < 1ull << BITS; i++) if (H[i]) { uint64_t k = H[i] - 1; fwrite(&k, 8, 1, f); } fclose(f); fprintf(stderr, "done: %llu points, %llu tracks, %llu by bike, %llu squares\n", (unsigned long long)pts, (unsigned long long)segs, (unsigned long long)cyc, (unsigned long long)used); }
