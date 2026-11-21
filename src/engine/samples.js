/**
 * Curated realistic sample snippets so users can immediately evaluate
 * how CodeOrigin distinguishes AI-generated, Human-written, Mixed, and Forensically-tagged code.
 */

export const SAMPLE_SNIPPETS = [
  {
    id: 'ai-python',
    name: 'Code AI điển hình (Python)',
    badge: 'Mẫu AI',
    language: 'python',
    filename: 'order_processor.py',
    description: 'Phong cách LLM chuẩn: comment từng bước, docstring đầy đủ, guard clause phòng thủ và khối demo.',
    code: `"""Module for processing customer orders with validation and discount logic."""

from typing import List, Dict, Any


def calculate_total(items: List[Dict[str, Any]], discount_rate: float = 0.0) -> float:
    """
    Calculate the final total price for a list of order items.

    Args:
        items (List[Dict[str, Any]]): A list of item dictionaries with price and quantity.
        discount_rate (float): Discount percentage between 0 and 1.

    Returns:
        float: The final calculated total amount.
    """
    # Step 1: Validate input parameters
    if not isinstance(items, list):
        raise ValueError("Invalid input provided: items must be a list.")

    if not (0.0 <= discount_rate <= 1.0):
        raise ValueError("Please provide a valid discount rate between 0 and 1.")

    # Step 2: Initialize total accumulator
    total_count = 0.0

    # Step 3: Iterate through each item and accumulate subtotal
    for item in items:
        try:
            price = float(item.get("price", 0))
            quantity = int(item.get("quantity", 1))
            total_count += price * quantity
        except Exception as e:
            print(f"❌ An error occurred while processing item: {e}")

    # Step 4: Apply discount and return the result
    formatted_result = round(total_count * (1.0 - discount_rate), 2)
    return formatted_result


# Example usage
if __name__ == "__main__":
    sample_data = [
        {"name": "apple", "price": 1.5, "quantity": 4},
        {"name": "banana", "price": 0.75, "quantity": 6},
    ]
    result = calculate_total(sample_data, discount_rate=0.1)
    print(f"✅ Total price: {result}")
`
  },
  {
    id: 'human-js',
    name: 'Code Người viết thực tế (JS)',
    badge: 'Mẫu Người',
    language: 'javascript',
    filename: 'rateLimiter.js',
    description: 'Phong cách dev thực chiến: tên biến viết tắt thực dụng, comment ghi chú bug/workaround, dấu vết chỉnh tay.',
    code: `// fix tam bug burst luc reconnect (JIRA-482)
// dung sliding window don gian, khong can redis cho worker noi bo
const buckets = new Map();

export function allowReq(ip, maxHits=60, winMs=60000) {
  const now = Date.now();
  let arr = buckets.get(ip);
  if (!arr) {
    arr = [];
    buckets.set(ip, arr);
  }

  // console.log('hits', ip, arr.length)
  while (arr.length && now - arr[0] > winMs) {
    arr.shift();
  }

  if (arr.length >= maxHits) return false;
  arr.push(now);

  // don rac khi map qua to, workaround tam truoc khi tach LRU
  if (buckets.size > 4000) {
    for (const [k, tsList] of buckets) {
      if (!tsList.length || now - tsList[tsList.length - 1] > winMs * 2) {
        buckets.delete(k);
      }
    }
  }
  return true;
}

export function resetIp(ip) {
  buckets.delete(ip);
}
`
  },
  {
    id: 'mixed-ts',
    name: 'Code Hỗn hợp / Copilot (TS)',
    badge: 'Mẫu Hỗn hợp',
    language: 'typescript',
    filename: 'useDebounce.ts',
    description: 'Hàm sạch do người viết kết hợp AI gợi ý một phần — nằm ở vùng trung gian.',
    code: `import { useEffect, useRef, useState } from 'react';

export interface DebounceOptions {
  delay: number;
  leading?: boolean;
}

// debounce hook cho thanh tim kiem san pham
export function useDebounce<T>(value: T, opts: DebounceOptions): T {
  const { delay, leading = false } = opts;
  const [debounced, setDebounced] = useState<T>(value);
  const firstRun = useRef(true);

  useEffect(() => {
    if (leading && firstRun.current) {
      firstRun.current = false;
      setDebounced(value);
      return;
    }

    const timer = setTimeout(() => {
      setDebounced(value);
    }, Math.max(0, delay));

    return () => clearTimeout(timer);
  }, [value, delay, leading]);

  return debounced;
}
`
  },
  {
    id: 'subtle-ai-vi',
    name: 'Code AI tiếng Việt + Dấu vết ẩn (JS)',
    badge: 'AI Tiếng Việt',
    language: 'javascript',
    filename: 'fetchUsers.js',
    description: 'Code AI viết comment tiếng Việt kèm gạch ngang typography (—) và placeholder API key.',
    code: `// Cấu hình endpoint — thay thế bằng URL thực tế của bạn
const API_URL = "https://api.example.com/v1/users";
const API_KEY = "YOUR_API_KEY"; // TODO: Replace with your actual API key

/**
 * Hàm hỗ trợ tải và lọc danh sách người dùng đang hoạt động.
 * @param {string} userInput - Từ khóa tìm kiếm.
 * @returns {Promise<Array>} Danh sách người dùng đã lọc.
 */
async function fetchData(userInput) {
  // Bước 1: Kiểm tra tính hợp lệ của dữ liệu đầu vào
  if (!userInput || typeof userInput !== "string") {
    throw new Error("Dữ liệu đầu vào không hợp lệ");
  }

  try {
    // Bước 2: Gửi yêu cầu tới máy chủ — đảm bảo đính kèm header xác thực
    const response = await fetch(API_URL, {
      headers: { Authorization: \`Bearer \${API_KEY}\` }
    });

    if (!response.ok) {
      throw new Error("Không thể tải dữ liệu từ máy chủ");
    }

    // Bước 3: Xử lý dữ liệu và lọc theo từ khóa
    const responseData = await response.json();
    const filteredItems = responseData.filter((item) =>
      item.name.toLowerCase().includes(userInput.toLowerCase())
    );

    // Bước 4: Trả về kết quả
    return filteredItems;
  } catch (error) {
    console.error("Đã xảy ra lỗi khi tải người dùng:", error);
    throw error;
  }
}

// Ví dụ sử dụng
fetchData("Alice").then((result) => console.log("🚀 Kết quả:", result));
`
  },
  {
    id: 'ai-html',
    name: 'Trang HTML do AI tạo (HTML)',
    badge: 'Mẫu AI HTML',
    language: 'html',
    filename: 'landing_page.html',
    description: 'Trang Landing Page HTML/CSS điển hình của AI: comment từng section, gradient #667eea/#764ba2, emoji card, copy marketing mẫu.',
    code: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>TechFlow — Next-Generation Productivity</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
      color: #1f2937;
    }
    .hero-section {
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      color: #fff;
      padding: 80px 24px;
      text-align: center;
    }
    .cta-button {
      padding: 12px 28px;
      border-radius: 8px;
      transition: all 0.3s ease;
    }
  </style>
</head>
<body>
  <!-- Navigation Bar -->
  <header class="navbar">
    <div class="nav-links">
      <a href="#features">Features</a>
      <a href="#pricing">Pricing</a>
      <a href="#contact">Contact</a>
    </div>
  </header>

  <!-- Hero Section -->
  <section class="hero-section">
    <div class="hero-content">
      <h1 class="hero-title">Elevate your workflow with TechFlow</h1>
      <p class="hero-subtitle">Streamline your daily tasks and unlock the power of modern automation.</p>
      <a href="#signup" class="cta-button">Get Started</a>
    </div>
  </section>

  <!-- Features Section -->
  <section id="features" class="features-section">
    <h2 class="section-title">Why Choose Us</h2>
    <div class="features-grid">
      <div class="feature-card">
        <h3>🚀 Lightning Fast</h3>
        <p>Built for modern teams who demand speed and reliability.</p>
      </div>
      <div class="feature-card">
        <h3>🔒 Enterprise Security</h3>
        <p>Your data is encrypted and protected around the clock.</p>
      </div>
      <div class="feature-card">
        <h3>⚡ Seamless Integration</h3>
        <p>Connect your favorite tools in seconds with zero friction.</p>
      </div>
    </div>
    <img src="https://placehold.co/800x400" alt="Dashboard preview">
  </section>

  <!-- Footer Section -->
  <footer class="footer-section">
    <p>&copy; 2026 TechFlow Inc. All rights reserved.</p>
  </footer>
</body>
</html>
`
  }
];
