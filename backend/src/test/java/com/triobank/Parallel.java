package com.triobank;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

/** Runs test tasks in parallel (docs/09-testing.md §4.2). All threads start at the same moment. */
public final class Parallel {

    private static final int TIMEOUT_SECONDS = 60;

    private Parallel() {
    }

    /**
     * @param threads size of the thread pool; with more tasks than threads the rest waits in a queue.
     *                A deadlock in the application shows up as a timeout here.
     * @return results in the order of the tasks
     */
    public static <T> List<T> run(List<Callable<T>> tasks, int threads) throws Exception {
        CountDownLatch start = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        try {
            List<Future<T>> futures = new ArrayList<>();
            for (Callable<T> task : tasks) {
                futures.add(pool.submit(() -> {
                    start.await();
                    return task.call();
                }));
            }
            start.countDown();
            List<T> results = new ArrayList<>();
            for (Future<T> future : futures) {
                results.add(future.get(TIMEOUT_SECONDS, TimeUnit.SECONDS));
            }
            return results;
        } finally {
            pool.shutdownNow();
        }
    }

}
