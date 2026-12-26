package com.agy.log;

import org.json.JSONArray;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Iterator;
import java.util.List;

/**
 * Thread-safe history of recent command execution responses.
 */
public final class CommandHistory {

    public static final int DEFAULT_CAPACITY = 100;
    private final int capacity;
    private final ArrayDeque<CommandRecord> history;

    public CommandHistory() {
        this(DEFAULT_CAPACITY);
    }

    public CommandHistory(int capacity) {
        this.capacity = Math.max(10, capacity);
        this.history = new ArrayDeque<>(this.capacity);
    }

    public synchronized void record(CommandRecord record) {
        if (record == null) return;
        while (history.size() >= capacity) {
            history.pollFirst();
        }
        history.addLast(record);
    }

    public synchronized List<CommandRecord> getRecent(int maxCount) {
        int size = history.size();
        int count = Math.min(Math.max(1, maxCount), size);
        if (count == 0) {
            return new ArrayList<>(0);
        }
        if (count == size) {
            return new ArrayList<>(history);
        }
        CommandRecord[] tail = new CommandRecord[count];
        Iterator<CommandRecord> it = history.descendingIterator();
        for (int i = count - 1; i >= 0 && it.hasNext(); i--) {
            tail[i] = it.next();
        }
        return new ArrayList<>(Arrays.asList(tail));
    }

    public synchronized CommandRecord getById(String id) {
        if (id == null) return null;
        for (CommandRecord r : history) {
            if (id.equals(r.id)) {
                return r;
            }
        }
        return null;
    }

    public static JSONArray toJsonArray(List<CommandRecord> records) {
        JSONArray arr = new JSONArray();
        if (records != null) {
            for (CommandRecord r : records) {
                arr.put(r.toJson());
            }
        }
        return arr;
    }
}
