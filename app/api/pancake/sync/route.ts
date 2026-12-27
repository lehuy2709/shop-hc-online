
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

const PANCAKE_SHOP_ID = "1636149879";
const PANCAKE_PAGE_ID = "1368501253015165";

// Chỉ đồng bộ đơn tạo trong tháng 12/2026
const START_DATE = Math.floor(
    new Date("2026-12-01T00:00:00+07:00").getTime() / 1000
);

const END_DATE = Math.floor(
    new Date("2027-01-01T00:00:00+07:00").getTime() / 1000
);

// Pancake trả thời gian UTC, đôi khi không có ký tự Z.
function parsePancakeDate(value: string): number {
    if (!value) return 0;

    const normalized =
        /Z$|[+-]\d{2}:\d{2}$/.test(value)
            ? value
            : `${value}Z`;

    return new Date(normalized).getTime();
}

async function pancakeGet(url: URL, apiKey: string) {
    url.searchParams.set("api_key", apiKey);

    const response = await fetch(url, {
        cache: "no-store",
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
        throw new Error(
            `Pancake API lỗi HTTP ${response.status}.`
        );
    }

    return result;
}

export async function POST() {
    try {
        // 1. Kiểm tra đăng nhập
        const supabase = await createClient();

        const {
            data: { user },
            error: authError,
        } = await supabase.auth.getUser();

        if (authError || !user) {
            return NextResponse.json(
                {
                    success: false,
                    error: "Vui lòng đăng nhập lại.",
                },
                { status: 401 }
            );
        }

        // 2. Kiểm tra thành viên cửa hàng
        const { data: member, error: memberError } = await supabase
            .from("shop_members")
            .select("shop_id")
            .eq("user_id", user.id)
            .maybeSingle();

        if (memberError) throw memberError;

        if (!member) {
            return NextResponse.json(
                {
                    success: false,
                    error: "Không tìm thấy cửa hàng.",
                },
                { status: 403 }
            );
        }

        // 3. Kiểm tra API key
        const apiKey = process.env.PANCAKE_API_KEY;

        if (!apiKey) {
            throw new Error(
                "Thiếu PANCAKE_API_KEY trên server."
            );
        }

        // 4. Lấy danh sách đơn Pancake
        const baseUrl =
            `https://pos.pages.fm/api/v1/shops/${PANCAKE_SHOP_ID}/orders`;

        const allOrders: any[] = [];

        // Bao gồm tất cả trạng thái cần theo dõi.
        // Không lấy trạng thái 7 (đã xóa).
        const statuses = [
            0, 1, 2, 3, 4, 5, 6,
            8, 9, 11, 12, 13, 15, 16, 17, 20,
        ];

        let page = 1;
        let totalPages = 1;

        while (page <= totalPages) {
            const url = new URL(baseUrl);

            url.searchParams.set("page_size", "50");
            url.searchParams.set("page_number", String(page));

            for (const status of statuses) {
                url.searchParams.append(
                    "filter_status[]",
                    String(status)
                );
            }

            url.searchParams.set("updateStatus", "inserted_at");
            url.searchParams.set("startDateTime", String(START_DATE));
            url.searchParams.set("endDateTime", String(END_DATE));
            url.searchParams.set("option_sort", "inserted_at_asc");

            const result = await pancakeGet(url, apiKey);

            if (!Array.isArray(result.data)) {
                throw new Error(
                    "Dữ liệu danh sách đơn Pancake không hợp lệ."
                );
            }

            allOrders.push(...result.data);

            const receivedPages = Number(result.total_pages);

            if (
                !Number.isInteger(receivedPages) ||
                receivedPages < 1
            ) {
                throw new Error(
                    "Pancake trả về thông tin phân trang không hợp lệ."
                );
            }

            totalPages = receivedPages;
            page++;

            if (page > 1000) {
                throw new Error(
                    "Số trang vượt giới hạn an toàn."
                );
            }
        }

        // 5. Lọc đúng Fanpage, trạng thái và thời gian tạo đơn
        const filteredOrders = allOrders.filter((order) => {
            const insertedAt = parsePancakeDate(order.inserted_at);

            return (
                String(order.page_id) === PANCAKE_PAGE_ID &&
                statuses.includes(Number(order.status)) &&
                insertedAt >= START_DATE * 1000 &&
                insertedAt < END_DATE * 1000
            );
        });

        let inserted = 0;
        let updated = 0;
        let skipped = 0;
        let itemCount = 0;
        let stockProcessed = 0;

        // 6. Lấy chi tiết và lưu từng đơn
        for (const summary of filteredOrders) {
            const systemId = Number(
                summary.system_id ?? summary.id
            );

            if (
                !Number.isSafeInteger(systemId) ||
                systemId <= 0
            ) {
                skipped++;
                continue;
            }

            const detailUrl = new URL(
                `https://pos.pages.fm/api/v1/shops/${PANCAKE_SHOP_ID}/orders/${systemId}`
            );

            const detailResult = await pancakeGet(
                detailUrl,
                apiKey
            );

            const order = detailResult.data || detailResult.order;

            if (!order) {
                throw new Error(
                    `Không lấy được chi tiết đơn ${systemId}.`
                );
            }

            if (
                !statuses.includes(Number(order.status)) ||
                String(order.page_id) !== PANCAKE_PAGE_ID
            ) {
                skipped++;
                continue;
            }

            const orderDate = parsePancakeDate(order.inserted_at);

            if (
                !orderDate ||
                orderDate < START_DATE * 1000 ||
                orderDate >= END_DATE * 1000
            ) {
                skipped++;
                continue;
            }

            // 7. Tìm đơn đã tồn tại để tránh tạo trùng
            const { data: existing, error: findError } =
                await supabase
                    .from("orders")
                    .select("id")
                    .eq("shop_id", member.shop_id)
                    .eq("pancake_system_id", systemId)
                    .maybeSingle();

            if (findError) throw findError;

            const pancakeStatus = Number(order.status);

            const statusMap: Record<number, string> = {
                0: "pending",
                1: "confirmed",
                2: "shipping",
                3: "delivered",
                4: "returning",
                5: "returned",
                6: "cancelled",
                8: "packing",
                9: "waiting_pickup",
                11: "restocking",
                12: "waiting_print",
                13: "printed",
                15: "partial_return",
                16: "collected",
                17: "waiting_confirmation",
                20: "purchased",
            };

            const orderPayload = {
                shop_id: member.shop_id,
                order_code: String(order.id ?? systemId),
                status: statusMap[pancakeStatus] || "confirmed",
                total_amount: Number(
                    order.total_price_after_sub_discount ??
                    order.total_price ??
                    0
                ),
                cod_amount: Number(
                    order.cod ?? order.money_to_collect ?? 0
                ),
                pancake_system_id: systemId,
                pancake_status: pancakeStatus,
                pancake_status_name: order.status_name || null,
                pancake_page_id: String(order.page_id),
                pancake_conversation_id:
                    order.conversation_id || null,
                pancake_updated_at: order.updated_at || null,
                // Lưu thời điểm tạo đơn gốc từ Pancake, không dùng thời điểm đồng bộ.
                created_at: new Date(orderDate).toISOString(),
            };

            let orderId: string;

            if (existing) {
                const { error } = await supabase
                    .from("orders")
                    .update(orderPayload)
                    .eq("id", existing.id)
                    .eq("shop_id", member.shop_id);

                if (error) throw error;

                orderId = existing.id;
                updated++;
            } else {
                const { data: created, error } = await supabase
                    .from("orders")
                    .insert({
                        ...orderPayload,
                        created_by: user.id,
                    })
                    .select("id")
                    .single();

                if (error) throw error;

                orderId = created.id;
                inserted++;
            }

            // 8. Đồng bộ sản phẩm trong đơn
            const items = Array.isArray(order.items)
                ? order.items
                : [];

            for (const item of items) {
                const itemId = Number(item.id);

                if (
                    !Number.isSafeInteger(itemId) ||
                    itemId <= 0
                ) {
                    continue;
                }

                const { data: existingItem, error: itemFindError } =
                    await supabase
                        .from("order_items")
                        .select(
                            "id, product_id, sku, unit_cost, cost_is_known"
                        )
                        .eq("shop_id", member.shop_id)
                        .eq("order_id", orderId)
                        .eq("pancake_item_id", itemId)
                        .maybeSingle();

                if (itemFindError) throw itemFindError;

                const pancakeProductId = Number(item.product_id);
                const validPancakeProductId =
                    Number.isSafeInteger(pancakeProductId) &&
                    pancakeProductId > 0
                        ? pancakeProductId
                        : null;

                const rawVariationId =
                    item.variation_id ??
                    item.variation_info?.id ??
                    item.variation_info?.variation_id ??
                    null;

                const parsedVariationId =
                    rawVariationId === null ||
                    rawVariationId === undefined ||
                    rawVariationId === ""
                        ? null
                        : Number(rawVariationId);

                const pancakeVariationId =
                    parsedVariationId !== null &&
                    Number.isSafeInteger(parsedVariationId) &&
                    parsedVariationId > 0
                        ? parsedVariationId
                        : null;

                // Chi ghep bang ID Pancake da khai bao trong bang anh xa.
                // Uu tien dung bien the; neu khong co bien the thi tim
                // anh xa cap san pham. Tuyet doi khong ghep theo ten.
                let mappedProduct: {
                    id: string;
                    sku: string;
                    cost_price: number;
                } | null = null;

                if (validPancakeProductId !== null) {
                    const findProductLink = async (
                        variationId: number | null
                    ) => {
                        let query = supabase
                            .from("pancake_product_links")
                            .select(
                                "product_id, products!inner(id, sku, cost_price)"
                            )
                            .eq("shop_id", member.shop_id)
                            .eq("pancake_shop_id", PANCAKE_SHOP_ID)
                            .eq("pancake_page_id", String(order.page_id))
                            .eq("pancake_product_id", validPancakeProductId)
                            .eq("is_active", true);

                        query =
                            variationId === null
                                ? query.is("pancake_variation_id", null)
                                : query.eq(
                                      "pancake_variation_id",
                                      variationId
                                  );

                        return await query.maybeSingle();
                    };

                    // Tim anh xa dung bien the truoc.
                    let linkResult =
                        pancakeVariationId !== null
                            ? await findProductLink(pancakeVariationId)
                            : await findProductLink(null);

                    if (linkResult.error) throw linkResult.error;

                    // Neu bien the chua co anh xa rieng, cho phep dung
                    // anh xa cap san pham lam phuong an du phong.
                    if (
                        !linkResult.data &&
                        pancakeVariationId !== null
                    ) {
                        linkResult = await findProductLink(null);
                        if (linkResult.error) throw linkResult.error;
                    }

                    const link = linkResult.data;

                    if (link?.products) {
                        const product = Array.isArray(link.products)
                            ? link.products[0]
                            : link.products;

                        if (product) {
                            mappedProduct = {
                                id: product.id,
                                sku: product.sku,
                                cost_price: Number(product.cost_price || 0),
                            };
                        }
                    }
                }

                // Du lieu dong bo tu Pancake; luu ca ID bien the neu co.
                const syncedItemPayload: Record<string, any> = {
                    pancake_product_id: validPancakeProductId,
                    pancake_variation_id: pancakeVariationId,
                    product_name:
                        item.variation_info?.name ||
                        item.product_name ||
                        "Sản phẩm Pancake",
                    quantity: Number(item.quantity || 0),
                    unit_price: Number(
                        item.variation_info?.retail_price || 0
                    ),
                    returned_quantity: Number(
                        item.returned_count || 0
                    ),
                };

                // Neu Pancake khong co ID hoac chua co anh xa bang ID,
                // thu tim bang ten da duoc nguoi dung duyet thu cong.
                // Khong tu dong tao lien ket cho ten moi.
                if (!mappedProduct) {
                    const approvedProductName = String(
                        item.variation_info?.name ||
                        item.product_name ||
                        "Sản phẩm Pancake"
                    ).trim();

                    if (approvedProductName) {
                        const { data: nameLink, error: nameLinkError } =
                            await supabase
                                .from("pancake_product_name_links")
                                .select(
                                    "product_id, products!inner(id, sku, cost_price)"
                                )
                                .eq("shop_id", member.shop_id)
                                .eq("pancake_shop_id", PANCAKE_SHOP_ID)
                                .eq("pancake_page_id", String(order.page_id))
                                .eq("product_name", approvedProductName)
                                .eq("is_active", true)
                                .maybeSingle();

                        if (nameLinkError) throw nameLinkError;

                        if (nameLink?.products) {
                            const product = Array.isArray(nameLink.products)
                                ? nameLink.products[0]
                                : nameLink.products;

                            if (product) {
                                mappedProduct = {
                                    id: product.id,
                                    sku: product.sku,
                                    cost_price: Number(product.cost_price || 0),
                                };
                            }
                        }
                    }
                }

                // Co anh xa: gan dung SKU va gia von tu danh muc.
                // Chua co anh xa: giu lien ket thu cong cu (neu co);
                // dong moi chua ghep de product_id = null, khong xuat kho.
                if (mappedProduct) {
                    syncedItemPayload.product_id = mappedProduct.id;
                    syncedItemPayload.sku = mappedProduct.sku;
                    syncedItemPayload.unit_cost = mappedProduct.cost_price;
                    syncedItemPayload.cost_is_known =
                        mappedProduct.cost_price > 0;
                }

                if (existingItem) {
                    const { error } = await supabase
                        .from("order_items")
                        .update(syncedItemPayload)
                        .eq("id", existingItem.id)
                        .eq("shop_id", member.shop_id);

                    if (error) throw error;
                } else {
                    const { error } = await supabase
                        .from("order_items")
                        .insert({
                            shop_id: member.shop_id,
                            order_id: orderId,
                            pancake_item_id: itemId,
                            ...syncedItemPayload,
                            product_id: mappedProduct?.id ?? null,
                            sku: mappedProduct?.sku ?? null,
                            unit_cost: mappedProduct?.cost_price ?? 0,
                            cost_is_known:
                                mappedProduct !== null &&
                                mappedProduct.cost_price > 0,
                            created_by: user.id,
                        });

                    if (error) throw error;
                }

                itemCount++;
            }

            // 9. Tự động xuất kho khi đơn đã nhận hàng
            if (pancakeStatus === 3) {
                const { data: stockResult, error: stockError } =
                    await supabase.rpc(
                        "deduct_stock_for_pancake_order",
                        {
                            p_order_id: orderId,
                        }
                    );

                if (stockError) {
                    throw new Error(
                        `Lỗi xuất kho đơn ${systemId}: ${stockError.message}`
                    );
                }

                if (stockResult?.success) {
                    stockProcessed += Number(
                        stockResult.deducted_items || 0
                    );
                }
            }
        }

        return NextResponse.json({
            success: true,
            total: filteredOrders.length,
            inserted,
            updated,
            skipped,
            item_count: itemCount,
            stock_processed: stockProcessed,
            message:
                "Đồng bộ đơn Pancake tháng 12/2026 hoàn tất.",
        });
    } catch (error: any) {
        console.error(
            "Pancake sync error:",
            error.message
        );

        return NextResponse.json(
            {
                success: false,
                error:
                    error.message ||
                    "Không thể đồng bộ Pancake.",
            },
            { status: 500 }
        );
    }
}
