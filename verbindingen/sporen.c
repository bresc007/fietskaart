/* Reads the public OpenStreetMap GPS archive (planet.openstreetmap.org/gps, unpacked tar on standard input) and keeps only one thing:
   which squares of 1/2000 degree were crossed by bike. No names, no times, no separate tracks.
     cc -O3 -pthread -o sporen sporen.c -lm && xz -dc gpx-planet-2013-04-09.tar.xz | ./sporen squares.bin tags.bin      (tags.bin from sporen_tags.py)
   A track that its maker tagged as car, train or walk never counts. One tagged as cycling counts at a median moving speed of 5 to 40 km/h.
   Any other counts at 9 to 32 km/h, with nine tenths of it under 45 km/h (on tagged tracks that rule keeps 84% of the bikes, 14% of the cars and 18% of the walks).
   Output: 64-bit numbers, square + 2^40 when a tagged bike track crossed it + 2^41 when two different tracks did. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include <math.h>
#include <pthread.h>
#define BITS 27
#define SIZE (1ull << BITS)
#define KEY ((1ull << 40) - 1)
#define CHUNK (24u << 20)
static uint64_t *H, used, segs, cyc, pts; static uint8_t tags[3000000];
static void put(double la, double lo, int id, int tagged) {
  uint64_t k = ((uint64_t)((la + 90) * 2000) << 20 | (uint64_t)((lo + 180) * 2000)) + 1, h = (k * 0x9E3779B97F4A7C15ull) >> (64 - BITS), me = (uint64_t)(id & 0xffff) << 42, o;
  for (;;) { o = __atomic_load_n(&H[h], __ATOMIC_RELAXED);
    if (!o) { if (used > SIZE / 10 * 9) return; if (__sync_bool_compare_and_swap(&H[h], 0, k | me | (uint64_t)tagged << 40)) { __sync_fetch_and_add(&used, 1); return; } continue; }
    if ((o & KEY) == k) { uint64_t n = o | (uint64_t)tagged << 40 | ((o ^ me) >> 42 & 0xffff ? 1ull << 41 : 0); if (n == o || __sync_bool_compare_and_swap(&H[h], o, n)) return; continue; }
    h = (h + 1) & (SIZE - 1); } }
typedef struct { double la, lo, t; } P; typedef struct { P *S; float *V; size_t n, cap; int id; } W;
static int cmp(const void *a, const void *b) { float x = *(float *)a, y = *(float *)b; return (x > y) - (x < y); }
static double dist(P a, P b) { double k = cos((a.la + b.la) * .00872664626), x = (b.lo - a.lo) * k, y = b.la - a.la; return 111320 * sqrt(x * x + y * y); }
static void end(W *w) {
  P *S = w->S; float *V = w->V; size_t m = 0, n = w->n; int tag = w->id > 0 && w->id < 3000000 ? tags[w->id] : 0; w->n = 0; if (n < 10) return; __sync_fetch_and_add(&segs, 1); __sync_fetch_and_add(&pts, n); if (tag == 2) return;
  for (size_t i = 1; i < n; i++) { double dt = S[i].t - S[i - 1].t; if (S[i].t > 0 && S[i - 1].t > 0 && dt > 0 && dt <= 60) { double v = dist(S[i - 1], S[i]) / dt * 3.6; if (v > 2) V[m++] = v; } }
  if (m < 10) return; qsort(V, m, sizeof *V, cmp); if (tag == 1 ? V[m / 2] < 5 || V[m / 2] > 40 : V[m / 2] < 9 || V[m / 2] > 32 || V[m * 9 / 10] > 45) return;
  __sync_fetch_and_add(&cyc, 1); put(S[0].la, S[0].lo, w->id, tag); for (size_t i = 1; i < n; i++) { double d = dist(S[i - 1], S[i]); int s = d < 400 ? (int)(d / 20) + 1 : 1; for (int q = 1; q <= s; q++) put(S[i - 1].la + (S[i].la - S[i - 1].la) * q / s, S[i - 1].lo + (S[i].lo - S[i - 1].lo) * q / s, w->id, tag); } }
static double num(const char *s) { int g = 0; double v = 0, f = 1; if (*s == '-') { g = 1; s++; } while (*s >= '0' && *s <= '9') v = v * 10 + *s++ - '0'; if (*s == '.') { s++; while (*s >= '0' && *s <= '9') { v = v * 10 + *s++ - '0'; f *= 10; } } return g ? -v / f : v / f; }
static double stamp(const char *s) { int y = atoi(s), mo = atoi(s + 5), d = atoi(s + 8), h = atoi(s + 11), mi = atoi(s + 14); if (y < 1990) return 0; y -= mo <= 2; int era = y / 400, yoe = y - era * 400, doy = (153 * (mo + (mo > 2 ? -3 : 9)) + 2) / 5 + d - 1; return (era * 146097. + yoe * 365 + yoe / 4 - yoe / 100 + doy) * 86400 + h * 3600 + mi * 60 + num(s + 17); }
static void parse(W *w, char *p, char *stop) { /* the buffer ends with 512 spaces */
  while (p < stop && (p = memchr(p, '<', stop - p))) {
    if (!strncmp(p, "<trkpt", 6)) { char *e = memchr(p, '>', 300), *a = e ? memmem(p, e - p, "lat=\"", 5) : 0, *o = e ? memmem(p, e - p, "lon=\"", 5) : 0; if (a && o) { if (w->n == w->cap) { w->cap *= 2; w->S = realloc(w->S, w->cap * sizeof *w->S); w->V = realloc(w->V, w->cap * sizeof *w->V); } double la = num(a + 5), lo = num(o + 5); if (la > -90 && la < 90 && lo >= -180 && lo < 180) w->S[w->n++] = (P){la, lo, 0}; } }
    else if (!strncmp(p, "<time>", 6) && w->n) w->S[w->n - 1].t = stamp(p + 6);
    else if (!strncmp(p, "</trkseg", 8) || !strncmp(p, "<trkseg", 7)) end(w);
    else if (!strncmp(p, "<?xml", 5)) { end(w); w->id = 0; for (char *q = p - 512, *z = p - 5; q < z; q++) if (!memcmp(q, ".gpx", 4) && q[-1] >= '0' && q[-1] <= '9') { char *b = q; while (b[-1] >= '0' && b[-1] <= '9') b--; w->id = atoi(b); break; } }
    p++; } }
/* a ring of buffers: one reader, some parsers; every buffer is cut at the start of a tar header, so that a track is never split */
#define RING 8
static struct { char *b; size_t len; int full; } ring[RING]; static int in, out, last; static pthread_mutex_t mx = PTHREAD_MUTEX_INITIALIZER; static pthread_cond_t cv = PTHREAD_COND_INITIALIZER;
static void *work(void *_) { W w = {malloc((1 << 20) * sizeof(P)), malloc((1 << 20) * sizeof(float)), 0, 1 << 20, 0};
  for (;;) { pthread_mutex_lock(&mx); while (out == in && !last) pthread_cond_wait(&cv, &mx); if (out == in) { pthread_mutex_unlock(&mx); return _; } int i = out++ % RING; pthread_mutex_unlock(&mx);
    parse(&w, ring[i].b + 512, ring[i].b + 512 + ring[i].len); end(&w); pthread_mutex_lock(&mx); ring[i].full = 0; pthread_cond_broadcast(&cv); pthread_mutex_unlock(&mx); } }
int main(int c, char **v) {
  H = calloc(SIZE, 8); FILE *t = c > 2 ? fopen(v[2], "rb") : 0; if (t) { if (!fread(tags, 1, sizeof tags, t)) return 1; fclose(t); }
  size_t cap = 8 * (size_t)CHUNK, have = 0; char *rest = malloc(cap); pthread_t th[3]; for (int i = 0; i < 3; i++) pthread_create(th + i, 0, work, 0); uint64_t g = 0; int eof = 0;
  while (!eof) { size_t r = 0, q; while (have < cap - 65536 && r < CHUNK && (q = fread(rest + have, 1, 65536, stdin)) > 0) { have += q; r += q; } eof = r == 0; size_t cut = have;
    if (!eof) { while (cut > 6 && memcmp(rest + cut - 6, "</gpx>", 6)) cut--; if (cut <= 6) { if (have < cap - 65536) continue; cut = have; } } /* a file larger than the store is cut */
    pthread_mutex_lock(&mx); int i = in % RING; while (ring[i].full) pthread_cond_wait(&cv, &mx); pthread_mutex_unlock(&mx);
    char *b = malloc(cut + 1024); free(ring[i].b); memset(b, ' ', 512); memcpy(b + 512, rest, cut); memset(b + 512 + cut, ' ', 511); b[cut + 1023] = 0; memmove(rest, rest + cut, have - cut); have -= cut;
    pthread_mutex_lock(&mx); ring[i].b = b; ring[i].len = cut; ring[i].full = 1; in++; pthread_cond_broadcast(&cv); pthread_mutex_unlock(&mx);
    if ((g + r) / 10000000000ull != g / 10000000000ull) fprintf(stderr, "%llu GB, %llu points, %llu tracks, %llu by bike, %llu squares\n", (unsigned long long)((g + r) / 1000000000), (unsigned long long)pts, (unsigned long long)segs, (unsigned long long)cyc, (unsigned long long)used); g += r; }
  pthread_mutex_lock(&mx); last = 1; pthread_cond_broadcast(&cv); pthread_mutex_unlock(&mx); for (int i = 0; i < 3; i++) pthread_join(th[i], 0);
  FILE *f = fopen(v[1], "wb"); for (uint64_t i = 0; i < SIZE; i++) if (H[i]) { uint64_t k = ((H[i] & KEY) - 1) | (H[i] & 3ull << 40); fwrite(&k, 8, 1, f); } fclose(f); fprintf(stderr, "done: %llu points, %llu tracks, %llu by bike, %llu squares\n", (unsigned long long)pts, (unsigned long long)segs, (unsigned long long)cyc, (unsigned long long)used); }
