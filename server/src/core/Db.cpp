#include "core/Db.h"

#include <stdexcept>

namespace dict {

DbPool::DbPool(std::string url, int size) : url_(std::move(url)), size_(size)
{
    idle_.reserve(size_);
    for (int i = 0; i < size_; ++i)
        idle_.push_back(std::make_unique<pqxx::connection>(url_));
}

DbPool::Lease DbPool::acquire(std::chrono::milliseconds timeout)
{
    std::unique_lock lock(mutex_);
    if (!available_.wait_for(lock, timeout, [this] { return !idle_.empty(); }))
        throw std::runtime_error("database pool exhausted: no free connection within timeout");
    auto conn = std::move(idle_.back());
    idle_.pop_back();
    lock.unlock();

    if (!conn || !conn->is_open())
        conn = std::make_unique<pqxx::connection>(url_);
    return Lease(*this, std::move(conn));
}

void DbPool::release(std::unique_ptr<pqxx::connection> conn)
{
    {
        std::lock_guard lock(mutex_);
        idle_.push_back(std::move(conn));
    }
    available_.notify_one();
}

} // namespace dict
