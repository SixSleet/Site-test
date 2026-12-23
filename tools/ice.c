// Grows one ice crystal in a chilled film, by the phase-field method of Kobayashi (1993):
// p is 1 in ice and 0 in water, T is the heat that freezing sets free. Heat escapes fastest
// from the tips, so tips run ahead and throw out side branches at sixty degrees.
// Writes, for every point, the step at which the ice arrived.  gcc -O3 -march=native -ffast-math -fopenmp ice.c -lm
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <omp.h>
int main(int c, char **v) {
  int n = atoi(v[1]), steps = atoi(v[2]); float K = atof(v[3]), delta = atof(v[4]), noise = atof(v[5]), eb = atof(v[6]), al = atof(v[7]), g = atof(v[8]); unsigned seed = atoi(v[9]); const char *out = v[10];
  float dx = .03f, dt = 2e-4f, tau = 3e-4f, turn = c > 11 ? atof(v[11]) : 0.f; size_t N = (size_t)n * n;
  float *p = aligned_alloc(64, N * 4), *q = aligned_alloc(64, N * 4), *T = aligned_alloc(64, N * 4), *U = aligned_alloc(64, N * 4), *A = aligned_alloc(64, N * 4), *B = aligned_alloc(64, N * 4), *E = aligned_alloc(64, N * 4), *a = aligned_alloc(64, N * 4), *z = aligned_alloc(64, N * 4);
  srand(seed); for (size_t i = 0; i < N; i++) { p[i] = T[i] = U[i] = q[i] = 0; a[i] = -1; }
  // slow variations in how cold the film is, so that no two arms match
  float *lo = malloc(4 * 24 * 24); for (int i = 0; i < 576; i++) lo[i] = rand() / (float)RAND_MAX - .5f;
  for (int y = 0; y < n; y++) for (int x = 0; x < n; x++) { float fx = x * 22.f / n, fy = y * 22.f / n; int X = fx, Y = fy; fx -= X; fy -= Y; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); z[y * (size_t)n + x] = (lo[Y * 24 + X] * (1 - fx) + lo[Y * 24 + X + 1] * fx) * (1 - fy) + (lo[Y * 24 + 24 + X] * (1 - fx) + lo[Y * 24 + 25 + X] * fx) * fy; }
  int h = n / 2; for (int y = -6; y <= 6; y++) for (int x = -6; x <= 6; x++) if (x * x + y * y < 30) { p[(h + y) * (size_t)n + h + x] = 1; a[(h + y) * (size_t)n + h + x] = 0; }
  float i2 = .5f / dx, lap = dt / (dx * dx) / 3.f, ct = cosf(6 * turn), st = sinf(6 * turn); int R = 24; double t0 = omp_get_wtime(); int s;
  for (s = 1; s <= steps; s++) {
    int y0 = h - R < 3 ? 3 : h - R, y1 = h + R > n - 3 ? n - 3 : h + R;
#pragma omp parallel for schedule(static)
    for (int y = y0 - 1; y < y1 + 1; y++) { size_t r = y * (size_t)n; 
#pragma omp simd
      for (int x = y0 - 1; x < y1 + 1; x++) { size_t i = r + x; float px = (p[i + 1] - p[i - 1]) * i2, py = (p[i + n] - p[i - n]) * i2, m2 = px * px + py * py + 1e-12f, C = (px * px - py * py) / m2, S = 2 * px * py / m2, c6 = C * C * C - 3 * C * S * S, s6 = 3 * C * C * S - S * S * S, cr = c6 * ct + s6 * st, sr = s6 * ct - c6 * st;
        float e = eb * (1 + delta * cr), ed = -eb * 6 * delta * sr; A[i] = e * ed * px; B[i] = e * ed * py; E[i] = e * e; } }
    int far = 0;
#pragma omp parallel for schedule(static) reduction(max:far)
    for (int y = y0; y < y1; y++) { size_t r = y * (size_t)n; unsigned w = seed * 7919u + s * 104729u + y * 1299709u; int f = 0;
#pragma omp simd reduction(max:f)
      for (int x = y0; x < y1; x++) { size_t i = r + x; float P = p[i], L = (2 * (p[i + 1] + p[i - 1] + p[i + n] + p[i - n]) + p[i + n + 1] + p[i + n - 1] + p[i - n + 1] + p[i - n - 1] - 12 * P) / (3 * dx * dx);
        float ex = (E[i + 1] - E[i - 1]) * i2, ey = (E[i + n] - E[i - n]) * i2, px = (p[i + 1] - p[i - 1]) * i2, py = (p[i + n] - p[i - n]) * i2;
        float k = g * (1 - T[i] + z[i] * .10f), m = al * .31831f * (k / (1 + .28f * k * k)); m = fabsf(k) > 1 ? al * .31831f * ((k > 0 ? 1.5708f : -1.5708f) - k / (k * k + .28f)) : m;
        unsigned u = w + x * 15485863u; u ^= u >> 15; u *= 2246822519u; u ^= u >> 13; u *= 3266489917u; u ^= u >> 16; float ch = (float)(int)(u & 0xffff) / 65536.f - .5f;
        float D = E[i] * L + ex * px + ey * py - (A[i + n] - A[i - n]) * i2 + (B[i + 1] - B[i - 1]) * i2 + P * (1 - P) * (P - .5f + m + noise * ch);
        float np = P + dt / tau * D; np = np < 0 ? 0 : np > 1 ? 1 : np; q[i] = np;
        U[i] = T[i] + lap * (2 * (T[i + 1] + T[i - 1] + T[i + n] + T[i - n]) + T[i + n + 1] + T[i + n - 1] + T[i - n + 1] + T[i - n - 1] - 12 * T[i]) + K * (np - P);
        int on = np > .5f && a[i] < 0; a[i] = on ? (float)s - (np - .5f) / (np - P + 1e-6f) : a[i]; int ax = x - h, ay = y - h; ax = ax < 0 ? -ax : ax; ay = ay < 0 ? -ay : ay; int d = ax > ay ? ax : ay; f = np > .02f && d > f ? d : f; }
      if (f > far) far = f; }
    float *w1 = p; p = q; q = w1; w1 = T; T = U; U = w1;
    if (far + 40 > R) R = far + 48; if (far > h - 12) break;
    if (s % 4000 == 0) fprintf(stderr, "%d far %d %.1fs\n", s, far, omp_get_wtime() - t0);
  }
  fprintf(stderr, "done %d %.1fs\n", s, omp_get_wtime() - t0);
  FILE *f = fopen(out, "wb"); fwrite(a, 4, N, f); fwrite(p, 4, N, f); fclose(f); return 0;
}
