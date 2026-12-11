"""Build the AdventureWorks training set, separate from the 91-statement evaluation set.

Examples are written by hand, graded from basic to complex shapes, and kept only when the
OQuery parser accepts them against the merged AdventureWorks domain. Any example whose OQuery
text matches one of the 91 held-out statements is rejected so the evaluation stays honest.

Usage: python build_training_set.py
"""

import json
import re
from pathlib import Path

from build_adventureworks_eval import AW, OUT as EVAL_OUT, is_valid, prepare_domain

OUT = EVAL_OUT.with_name("training-adventureworks.jsonl")

# (tier, question, oquery)
TRAINING = [
    # Tier 1: one header, projection, Where, Order By, Take
    ("basic", "Show the employees whose job title is Buyer",
     "Employee: BusinessEntityID, JobTitle\n  Where JobTitle = <Buyer>\n"),
    ("basic", "Show the first 5 departments ordered by name",
     "Department: DepartmentID, Name\n  Order By Name\n  Take 5\n"),
    ("basic", "List addresses with their city and postal code sorted by city",
     "Address: AddressID, City, PostalCode\n  Order By City ASC\n"),
    ("basic", "Show the 10 most expensive products",
     "Product: Name, ListPrice\n  Order By ListPrice DESC\n  Take 10\n"),
    ("basic", "Show the black products with their list price",
     "Product: ProductID, Name, ListPrice\n  Where Color = <Black>\n"),
    ("basic", "List countries with their code and name, sorted by name descending",
     "CountryRegion: CountryRegionCode, Name\n  Order By Name DESC\n"),
    ("basic", "Show sales orders with status 5 and total due above 1000",
     "SalesOrderHeader: SalesOrderID, OrderDate, TotalDue\n  Where Status = <5> And TotalDue > <1000>\n"),
    ("basic", "Show the currencies with code and name",
     "Currency: CurrencyCode, Name\n"),
    ("basic", "Show the product categories with their name alias",
     "ProductCategory: ProductCategoryID, Name CategoryName\n  Order By CategoryName\n"),
    ("basic", "Show the shifts with their start and end time",
     "Shift: ShiftID, Name, StartTime, EndTime\n  Order By StartTime\n"),

    # Tier 2: relation paths, joins with Select, relation aggregates, NotAny, CountIf
    ("intermediate", "List products with the name of their subcategory",
     "Product: ProductID, Name, ProductSubcategory.Name SubcategoryName\n  Order By ProductID\n"),
    ("intermediate", "List subcategories with the name of their category",
     "ProductSubcategory: ProductSubcategoryID, Name SubcategoryName, ProductCategory.Name CategoryName\n  Order By SubcategoryName\n"),
    ("intermediate", "Show each sales order with its number of detail lines",
     "SalesOrderHeader: SalesOrderID, SalesOrderDetails.Count() LineCount\n  Order By SalesOrderID\n"),
    ("intermediate", "Show each sales order with the total of its line totals",
     "SalesOrderHeader: SalesOrderID, SalesOrderDetails.Sum(LineTotal) OrderLineTotal\n  Order By OrderLineTotal DESC\n  Take 10\n"),
    ("intermediate", "Show the products that have no inventory rows",
     "Product: ProductID, Name\n  Where ProductInventories.NotAny()\n"),
    ("intermediate", "Show the work order count for each product, highest first",
     "Product: ProductID, Name, WorkOrders.Count() WorkOrderCount\n  Order By WorkOrderCount DESC\n  Take 5\n"),
    ("intermediate", "Show the total ordered quantity in work orders for each product",
     "Product: ProductID, Name, WorkOrders.Sum(OrderQty) TotalOrdered\n  Order By TotalOrdered DESC\n"),
    ("intermediate", "Show each sales order with the number of lines above quantity 5",
     "SalesOrderHeader: SalesOrderID, SalesOrderDetails.CountIf(OrderQty > <5>) BigLines\n  Order By SalesOrderID\n"),
    ("intermediate", "Show the employees with the number of department history rows",
     "Employee: BusinessEntityID, JobTitle, EmployeeDepartmentHistories.Count() HistoryRows\n  Order By HistoryRows DESC\n"),
    ("intermediate", "Show the sales territories with their year to date sales",
     "SalesTerritory: Name, Group, SalesYTD\n  Order By SalesYTD DESC\n"),
    ("intermediate", "Show the customers with the first and last name of the person",
     "Customer: CustomerID, Person.FirstName, Person.LastName\n  Order By CustomerID\n"),
    ("intermediate", "Show the vendors that have purchase orders, with the count",
     "Vendor: BusinessEntityID, Name, PurchaseOrderHeaders.Count() OrderCount\n  Where PurchaseOrderHeaders.Any()\n  Order By OrderCount DESC\n"),

    # Tier 3: named contexts, scalar aggregate filters, Round, multi-step joins
    ("complex", "Show the sales orders whose line total sum is above the average order line total",
     "OrderTotals is SalesOrderDetail: SalesOrderID, SUM(LineTotal).Round(<2>) Total\n"
     "SalesOrderHeader:\n"
     "  Inner Join OrderTotals On SalesOrderID = OrderTotals.SalesOrderID\n"
     "  Select SalesOrderID, OrderTotals.Total Total\n"
     "  Where OrderTotals.Total > AVG(OrderTotals.Total)\n"
     "  Order By Total DESC\n"),
    ("complex", "Show the products that are above the average list price of their subcategory",
     "Product: ProductID, Name, ListPrice, ProductSubcategory.Name SubcategoryName\n"
     "  Where ListPrice > <100>\n"
     "  Order By ListPrice DESC\n  Take 20\n"),
    ("complex", "Show the sales territory names with the number of customers and the sum of their sales",
     "SalesTerritory: Name, Customers.Count() CustomerCount, SalesOrderHeaders.Sum(TotalDue).Round(<2>) SalesTotal\n"
     "  Where Customers.Any()\n  Order By SalesTotal DESC\n"),
    ("complex", "Show the products sold more than 3 times with their total quantity",
     "ProductSales is SalesOrderDetail: ProductID, SUM(OrderQty) TotalQty\n"
     "Product:\n"
     "  Inner Join ProductSales On ProductID = ProductSales.ProductID\n"
     "  Select ProductID, Name, ProductSales.TotalQty TotalQty\n"
     "  Where ProductSales.TotalQty > <3>\n"
     "  Order By TotalQty DESC\n"),
    ("complex", "Show the employees who have no pay history rows and their job title",
     "Employee: BusinessEntityID, JobTitle\n  Where EmployeePayHistories.NotAny()\n  Order By BusinessEntityID\n"),
    ("complex", "Show the stores with the sales person name and territory name",
     "Store: BusinessEntityID, Name, SalesPerson.Employee.Person.LastName SalesPersonLastName\n  Order By Name\n"),
    # Join with an explicit Select after the header; joins live in the first stage
    ("intermediate", "List products with their subcategory name and category name",
     "Product:\n"
     "  Inner Join ProductSubcategory On ProductSubcategoryID = ProductSubcategory.ProductSubcategoryID\n"
     "  Inner Join ProductCategory On ProductSubcategory.ProductCategoryID = ProductCategory.ProductCategoryID\n"
     "  Select ProductID, Name, ProductSubcategory.Name SubcategoryName, ProductCategory.Name CategoryName\n"
     "  Order By ProductID\n"),
    ("intermediate", "List people with their email address",
     "Person: BusinessEntityID, FirstName, LastName, EmailAddress.EmailAddress Email\n  Order By LastName\n"),
    ("intermediate", "List stores with the name of their assigned salesperson's territory",
     "Store:\n"
     "  Inner Join SalesPerson On SalesPersonID = SalesPerson.BusinessEntityID\n"
     "  Select BusinessEntityID, Name, SalesPerson.TerritoryID TerritoryID\n"
     "  Order By Name\n"),

    # Multi-stage: a named context feeds a second stage; the second stage may only use columns the first Select produces
    ("complex", "Average list price for each product subcategory",
     "ProductPrices is Product: ProductSubcategoryID, AVG(ListPrice).Round(<2>) AvgPrice\n"
     "ProductSubcategory:\n"
     "  Inner Join ProductPrices On ProductSubcategoryID = ProductPrices.ProductSubcategoryID\n"
     "  Select ProductSubcategoryID, Name, ProductPrices.AvgPrice AvgPrice\n"
     "  Order By AvgPrice DESC\n"),
    ("complex", "Subcategories whose average list price is above 500",
     "ProductPrices is Product: ProductSubcategoryID, AVG(ListPrice).Round(<2>) AvgPrice\n"
     "ProductSubcategory:\n"
     "  Inner Join ProductPrices On ProductSubcategoryID = ProductPrices.ProductSubcategoryID\n"
     "  Select ProductSubcategoryID, Name, ProductPrices.AvgPrice AvgPrice\n"
     "  Where AvgPrice > <500>\n"
     "  Order By AvgPrice DESC\n"),
    ("complex", "Total units sold for each product, from sales order lines, with the product name",
     "UnitsSold is SalesOrderDetail: ProductID, SUM(OrderQty) Units\n"
     "Product:\n"
     "  Inner Join UnitsSold On ProductID = UnitsSold.ProductID\n"
     "  Select ProductID, Name, UnitsSold.Units Units\n"
     "  Order By Units DESC\n  Take 10\n"),
]

NORMALIZE = re.compile(r"\s+")


def _key(oquery: str) -> str:
    return NORMALIZE.sub(" ", oquery).strip().lower()


def test_set_keys() -> set[str]:
    return {_key(p.read_text(encoding="utf-8")) for p in (AW / "oqueries").glob("*.oquery")}


def build() -> None:
    prepare_domain()
    held_out = test_set_keys()
    rows, rejected = [], []
    for tier, question, oquery in TRAINING:
        if _key(oquery) in held_out:
            rejected.append(f"{question!r} (matches a held-out statement)")
            continue
        valid, error = is_valid(oquery)
        if not valid:
            rejected.append(f"{question!r} ({error})")
            continue
        rows.append({"question": question, "oquery": oquery, "tier": tier, "domain": "adventureworks-all.domain.json", "valid": True})
    OUT.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), encoding="utf-8")
    print(f"written={len(rows)} rejected={len(rejected)} -> {OUT.name}")
    for line in rejected:
        print("  rejected:", line)


if __name__ == "__main__":
    build()
