#pragma once

#include <pqxx/pqxx>

#include <chrono>
#include <condition_variable>
#include <memory>
#include <mutex>
#include <string>
#include <vector>

namespace dict {

// Fixed-size PostgreSQL connection pool. Lease a connection with acquire(); it returns to the pool when the lease dies.
// Broken connections are replaced transparently on the next acquire().
class DbPool {
public:
    class Lease {
    public:
        Lease(DbPool& pool, std::unique_ptr<pqxx::connection> conn) : pool_(&pool), conn_(std::move(conn)) {}
        Lease(Lease&& other) noexcept : pool_(other.pool_), conn_(std::move(other.conn_)) {}
        Lease(const Lease&) = delete;
        Lease& operator=(const Lease&) = delete;
        ~Lease() { if (conn_) pool_->release(std::move(conn_)); }

        pqxx::connection& operator*() { return *conn_; }
        pqxx::connection* operator->() { return conn_.get(); }

    private:
        DbPool* pool_;
        std::unique_ptr<pqxx::connection> conn_;
    };

    DbPool(std::string url, int size);

    Lease acquire(std::chrono::milliseconds timeout = std::chrono::seconds(5));
    int size() const { return size_; }

private:
    void release(std::unique_ptr<pqxx::connection> conn);

    std::string url_;
    int size_;
    std::mutex mutex_;
    std::condition_variable available_;
    std::vector<std::unique_ptr<pqxx::connection>> idle_;
};

} // namespace dict
