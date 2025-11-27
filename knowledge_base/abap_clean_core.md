# SAP ABAP Clean Core 开发规范与知识库

> **版本**: 1.1
> **更新日期**: 2023-10-27
> **来源**: 基于 SAP S/4HANA Clean Core 战略报告及 Clean ABAP 风格指南整合

本知识库旨在指导 AI 生成符合 SAP Clean Core 战略的高质量、可升级且逻辑自洽的 ABAP 代码。涵盖架构原则、开发模型、编码规范及实战代码示例。

---

## 1. 核心原则 (Core Principles)

**Clean Core (清洁核心)** 是 SAP S/4HANA 现代化的基石，旨在实现 ERP 系统的“零修改”或“最小化修改”，确保系统始终具备云就绪 (Cloud Ready) 和易升级 (Upgrade Safe) 的特性。

### 1.1 扩展性等级概念 (Clean Core Levels)
AI 在生成代码时，应优先遵循 **Level A** 标准，必要时使用 **Level B**，尽量避免 **Level C/D**。

*   **Level A (Cloud Compliant) [绿色]**: 
    *   **适用**: 新开发项目 (Greenfield)。
    *   **特征**: 严格遵循 **ABAP Cloud** 开发模型，仅使用 SAP **Released APIs** (公开 API)。
    *   **升级风险**: 零。
*   **Level B (Classic API) [琥珀色]**: 
    *   **适用**: 缺少 Released API 时的替代方案。
    *   **特征**: 使用 **Classic ABAP**，但调用的是长期稳定且被 SAP 归类为 "Classic API" 的对象 (如部分 BAPI)。
*   **Level C (Conditionally Clean) [橙色]**: 
    *   **特征**: 使用未发布但暂无替代品的内部对象。需密切监控。
*   **Level D (Not Clean) [红色]**: 
    *   **特征**: 修改标准代码 (Modifications)，使用隐式增强，直接访问数据库表。**绝对禁止 AI 生成此类代码**。

---

## 2. ABAP Cloud 开发模型 (Development Model)

所有新代码必须基于 **ABAP Cloud** 模型构建。这不仅是语法限制，更是架构范式的转变。

### 2.1 强制约束
*   **语言版本**: 必须使用 `ABAP Language Version 5` (ABAP for Cloud Development)。
*   **禁用技术**: 
    *   ❌ `SELECT * FROM dbtab` (直接访问数据库表)。
    *   ❌ `CALL FUNCTION '...'` (调用未发布的功能模块)。
    *   ❌ `Dynpro`, `Web Dynpro` (传统 UI 技术)。
    *   ❌ 文件 I/O, 操作系统命令。
*   **推荐替代**:
    *   ✅ 数据访问: 使用 **CDS Views** (Core Data Services)。
    *   ✅ 业务逻辑: 使用 **RAP** (RESTful Application Programming Model)。
    *   ✅ UI: 使用 **SAP Fiori** (基于 OData 服务)。

### 2.2 关键组件架构
1.  **数据模型**: CDS Interface Views (基础层) -> CDS Projection Views (消费层)。
2.  **行为模型**: Behavior Definition (BDEF) 定义操作 (Create, Update, Delete, Actions)，Behavior Implementation (BIMP) 实现逻辑。
3.  **服务暴露**: Service Definition -> Service Binding (OData V2/V4)。

---

## 3. Clean ABAP 编码风格 (Coding Guidelines)

代码必须清晰、易读且符合现代语法。基于 [Clean ABAP Styleguide](https://github.com/SAP/styleguides/blob/main/clean-abap/CleanABAP.md)。

### 3.1 命名规范
*   **类/接口**: 全局类 `ZCL_`, 接口 `ZIF_`。
*   **局部变量**: `lv_`, `ls_` (结构), `lt_` (表), `lo_` (对象) - *注: Clean ABAP 推荐去匈牙利命名法 (即使用 `account_name` 而非 `lv_account_name`)，但在 SAP 传统生态中匈牙利法仍普遍，AI 应根据用户偏好调整，默认推荐描述性命名。*
*   **常量**: `lc_`, `gc_`。

### 3.2 现代语法示例 (Do's and Don'ts)

| 场景 | ❌ 避免 (Dirty/Obsolete) | ✅ 推荐 (Clean/Modern) |
| :--- | :--- | :--- |
| **对象创建** | `CREATE OBJECT lo_obj EXPORTING...` | `DATA(lo_obj) = NEW zcl_class( ... ).` |
| **结构赋值** | `ls_data-field1 = 'A'. ls_data-field2 = 'B'.` | `ls_data = VALUE #( field1 = 'A' field2 = 'B' ).` |
| **内表读取** | `READ TABLE lt_tab INTO ls_res WITH KEY...` | `TRY. DATA(ls_res) = lt_tab[ key = val ]. CATCH cx_sy_itab_line_not_found. ENDTRY.` |
| **字符串操作** | `CONCATENATE a b INTO c.` | `DATA(c) = |{ a }{ b }|.` |
| **判空** | `IF lt_table IS NOT INITIAL.` | `IF lt_table IS NOT INITIAL.` (或 `IF line_exists( ... )` ) |

---

## 4. 实战代码模式 (Code Patterns)

### 4.1 RAP 业务对象骨架 (RAP Business Object)

**1. CDS Root View Entity (Interface View)**
```abap
@AccessControl.authorizationCheck: #CHECK
@EndUserText.label: 'Travel Root View'
define root view entity ZI_Travel
  as select from ztravel_table as Travel
{
  key travel_id     as TravelID,
      agency_id     as AgencyID,
      customer_id   as CustomerID,
      begin_date    as BeginDate,
      end_date      as EndDate,
      @Semantics.amount.currencyCode: 'CurrencyCode'
      booking_fee   as BookingFee,
      currency_code as CurrencyCode,
      /* Associations */
      _Agency,
      _Customer
}
```

**2. Behavior Definition (BDEF)**
```abap
managed implementation in class zbp_i_travel unique;
strict ( 2 );

define behavior for ZI_Travel alias Travel
persistent table ztravel_table
lock master
authorization master ( instance ) 
// etag master LastChangedAt 
{
  create;
  update;
  delete;
  
  // Validations
  validation validateCustomer on save { field CustomerID; create; }
  
  // Actions
  action ( features : instance ) acceptTravel result [1] $self;
  
  mapping for ztravel_table
  {
    TravelID = travel_id;
    AgencyID = agency_id;
    // ... mapping other fields
  }
}
```

### 4.2 包装器模式 (Wrapper Pattern for Tier 2)
当必须使用未发布的 BAPI (如 `BAPI_SALESORDER_CREATEFROMDAT2`) 时，创建一个包装类。

```abap
CLASS zcl_so_wrapper DEFINITION
  PUBLIC
  FINAL
  CREATE PUBLIC.

  PUBLIC SECTION.
    " 接口仅使用基础类型，符合 ABAP Cloud 标准
    INTERFACES zif_so_wrapper.
    
  PROTECTED SECTION.
  PRIVATE SECTION.
ENDCLASS.

CLASS zcl_so_wrapper IMPLEMENTATION.
  METHOD zif_so_wrapper~create_order.
    " 在此类内部，可以调用未发布的 BAPI
    " 但此类的消费者 (RAP BO) 不需要知道这一点
    
    DATA: ls_header TYPE bapisdhd1.
    " ... 准备数据 ...

    CALL FUNCTION 'BAPI_SALESORDER_CREATEFROMDAT2'
      EXPORTING
        order_header_in = ls_header
      IMPORTING
        salesdocument   = rv_sales_order_id
      TABLES
        return          = rt_messages.
        
    " 必须处理错误并转换为标准异常或消息类
  ENDMETHOD.
ENDCLASS.
```

---

## 5. 治理与质量检查 (Governance)

*   **ATC 检查**: 代码必须通过 `ABAP_CLOUD_READINESS` 检查变体。
*   **静态分析**: 使用 `abaplint` 进行代码风格检查。
*   **单元测试**: 业务逻辑必须包含 `ABAP Unit` 测试类 (`FOR TESTING`)。

