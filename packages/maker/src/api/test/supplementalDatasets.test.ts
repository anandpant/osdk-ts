/*
 * Copyright 2026 Palantir Technologies, Inc. All rights reserved.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { beforeEach, describe, expect, it } from "vitest";

import { defineObject } from "../defineObject.js";
import { defineOntology } from "../defineOntology.js";
import type { ObjectTypeDatasourceDefinition_supplementalDataset } from "../object/ObjectTypeDatasourceDefinition.js";
import type { ObjectTypeDefinition } from "../object/ObjectTypeDefinition.js";
import { expectValidationIssues, getObjectBlock } from "./testUtils.js";

const costsDataset: ObjectTypeDatasourceDefinition_supplementalDataset = {
  type: "supplementalDataset",
  name: "costs",
  properties: ["cost"],
};

function deviceDefinition(
  overrides: Partial<ObjectTypeDefinition> = {},
): ObjectTypeDefinition {
  return {
    apiName: "device",
    displayName: "Device",
    pluralDisplayName: "Devices",
    primaryKeyPropertyApiName: "id",
    titlePropertyApiName: "label",
    properties: {
      id: { type: "string" },
      label: { type: "string" },
      cost: { type: "double" },
    },
    datasources: [{ type: "dataset" }, costsDataset],
    ...overrides,
  };
}

describe("supplemental datasets", () => {
  beforeEach(async () => {
    await defineOntology("com.palantir.", () => {}, undefined);
  });

  it("maps disjoint columns to the base and supplemental datasets with the primary key in both", () => {
    defineObject(deviceDefinition());

    const { datasources } = getObjectBlock("com.palantir.device");
    expect(datasources).toEqual([
      expect.objectContaining({
        datasourceName: "com.palantir.device",
        datasource: {
          type: "datasetV2",
          datasetV2: {
            datasetRid: "com.palantir.device",
            propertyMapping: {
              id: { type: "column", column: "id" },
              label: { type: "column", column: "label" },
            },
          },
        },
      }),
      expect.objectContaining({
        datasourceName: "com.palantir.device.costs",
        datasource: {
          type: "datasetV2",
          datasetV2: {
            datasetRid: "com.palantir.device.costs",
            propertyMapping: {
              id: { type: "column", column: "id" },
              cost: { type: "column", column: "cost" },
            },
          },
        },
      }),
    ]);
  });

  it("keeps the base datasource identical to the single-dataset object it extends", async () => {
    defineObject(
      deviceDefinition({
        properties: { id: { type: "string" }, label: { type: "string" } },
        datasources: [{ type: "dataset" }],
      }),
    );
    const [singleBase] = getObjectBlock("com.palantir.device").datasources;

    await defineOntology("com.palantir.", () => {}, undefined);
    defineObject(deviceDefinition());
    const [multiBase] = getObjectBlock("com.palantir.device").datasources;

    expect(multiBase).toEqual(singleBase);
  });

  it("still rejects two base datasets", () => {
    const definition = deviceDefinition({
      datasources: [{ type: "dataset" }, { type: "dataset" }],
    });
    expectValidationIssues(
      () => defineObject(definition),
      ["more than one base datasource (got: [dataset, dataset])"],
    );
  });

  it("rejects a missing base dataset", () => {
    const definition = deviceDefinition({
      datasources: [costsDataset],
    });
    expectValidationIssues(
      () => defineObject(definition),
      ['requires exactly one base datasource of type "dataset"'],
    );
  });

  it("rejects a non-dataset base datasource", () => {
    const definition = deviceDefinition({
      datasources: [{ type: "restrictedView" }, costsDataset],
    });
    expectValidationIssues(
      () => defineObject(definition),
      ['requires exactly one base datasource of type "dataset"'],
    );
  });

  it("rejects duplicate names", () => {
    const definition = deviceDefinition({
      properties: {
        id: { type: "string" },
        label: { type: "string" },
        cost: { type: "double" },
        price: { type: "double" },
      },
      datasources: [
        { type: "dataset" },
        costsDataset,
        {
          type: "supplementalDataset",
          name: "costs",
          properties: ["price"],
        },
      ],
    });
    expectValidationIssues(
      () => defineObject(definition),
      ['more than one supplemental dataset named "costs"'],
    );
  });

  it("rejects a name that is not a plain identifier", () => {
    const definition = deviceDefinition({
      datasources: [
        { type: "dataset" },
        {
          type: "supplementalDataset",
          name: "derived.0",
          properties: ["cost"],
        },
      ],
    });
    expectValidationIssues(
      () => defineObject(definition),
      ['supplemental dataset name "derived.0"'],
    );
  });

  it("rejects a supplemental dataset with no properties", () => {
    const definition = deviceDefinition({
      datasources: [
        { type: "dataset" },
        { type: "supplementalDataset", name: "costs", properties: [] },
      ],
    });
    expectValidationIssues(
      () => defineObject(definition),
      ['supplemental dataset "costs" with no properties'],
    );
  });

  it("rejects an unknown property", () => {
    const definition = deviceDefinition({
      datasources: [
        { type: "dataset" },
        {
          type: "supplementalDataset",
          name: "costs",
          properties: ["price"],
        },
      ],
    });
    expectValidationIssues(
      () => defineObject(definition),
      ['maps unknown property "price"'],
    );
  });

  it("rejects listing the primary key as a supplemental property", () => {
    const definition = deviceDefinition({
      datasources: [
        { type: "dataset" },
        {
          type: "supplementalDataset",
          name: "costs",
          properties: ["id", "cost"],
        },
      ],
    });
    expectValidationIssues(
      () => defineObject(definition),
      ['lists primary key "id"'],
    );
  });

  it("rejects a property claimed by two datasets", () => {
    const definition = deviceDefinition({
      datasources: [
        { type: "dataset" },
        costsDataset,
        {
          type: "supplementalDataset",
          name: "prices",
          properties: ["cost"],
        },
      ],
    });
    expectValidationIssues(
      () => defineObject(definition),
      [
        'maps property "cost" to both supplemental datasets "costs" and "prices"',
      ],
    );
  });

  it("rejects a media reference property", () => {
    const definition = deviceDefinition({
      properties: {
        id: { type: "string" },
        label: { type: "string" },
        cost: { type: "mediaReference" },
      },
    });
    expectValidationIssues(
      () => defineObject(definition),
      ['cannot map property "cost" to supplemental dataset "costs"'],
    );
  });

  it("rejects edits", () => {
    const definition = deviceDefinition({ editsEnabled: true });
    expectValidationIssues(
      () => defineObject(definition),
      ["must be read-only"],
    );
  });

  it("rejects an empty backing datasource", () => {
    const definition = deviceDefinition({
      includeEmptyBackingDatasource: true,
    });
    expectValidationIssues(
      () => defineObject(definition),
      ["cannot use includeEmptyBackingDatasource"],
    );
  });

  it("rejects an object security policy on the base dataset", () => {
    const definition = deviceDefinition({
      datasources: [
        { type: "dataset", objectSecurityPolicy: { name: "policy" } },
        costsDataset,
      ],
    });
    expectValidationIssues(
      () => defineObject(definition),
      ["cannot set objectSecurityPolicy on its base dataset"],
    );
  });

  it("rejects a security policy spread onto a supplemental dataset", () => {
    const security = { objectSecurityPolicy: { name: "policy" } };
    const definition = deviceDefinition({
      datasources: [{ type: "dataset" }, { ...costsDataset, ...security }],
    });

    expectValidationIssues(
      () => defineObject(definition),
      [
        {
          path: ["datasources", 1, "objectSecurityPolicy"],
          message: expect.stringContaining("cannot set objectSecurityPolicy"),
        },
      ],
    );
  });

  it("rejects property security groups on the base dataset", () => {
    const definition = deviceDefinition({
      datasources: [
        {
          type: "dataset",
          propertySecurityGroups: [{ name: "labels", properties: ["label"] }],
        },
        costsDataset,
      ],
    });
    expectValidationIssues(
      () => defineObject(definition),
      ["cannot set propertySecurityGroups on its base dataset"],
    );
  });

  it("rejects a marking property", () => {
    const definition = deviceDefinition({
      properties: {
        id: { type: "string" },
        label: { type: "string" },
        cost: { type: "double" },
        classification: {
          type: {
            type: "marking",
            markingType: "CBAC",
            markingInputGroupName: "classificationGroup",
          },
        },
      },
    });
    expectValidationIssues(
      () => defineObject(definition),
      ['cannot have marking property "classification"'],
    );
  });
});
