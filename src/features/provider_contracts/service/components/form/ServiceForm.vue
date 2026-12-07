<!-- ServiceForm.vue -->
<script setup>
import Form from "@/components/new_form_builder/Form.vue";
import Input from "@/components/new_form_elements/Input.vue";
import Textarea from "@/components/new_form_elements/Textarea.vue";
import Select from "@/components/new_form_elements/Select.vue";
import { computed } from "vue";


const props = defineProps({
  services: {
    type: Object,
    required: false,
  },
});

const statusOptions = [
  ['ACTIVE', 'INACTIVE'] // or ['ACTIVE', 'INACTIVE']
];

// A service with a hub id came from the provider: its code, name and details change only through the
// provider's change requests, so only the price is edited here. A service added on the payer (no hub id)
// can be fully edited; its code must not be on the contract already (checked by the server).
const readonly = computed(() => !!props.services?.serviceId);
</script>

<template>
  <Form
    class="grid grid-cols-1 gap-6 md:grid-cols-2"
    :inner="false"
    id="serviceForm"
    v-slot="{}"
  >
    <!-- First Column -->
    <div class="space-y-6">
      <div v-if="props.services?.serviceId">
        <Input
          name="serviceId"
          label="Service Id (from the provider)"
          :value="props.services?.serviceId || ''"
          :attributes="{ readonly: true }"
        />
      </div>
      <p v-if="readonly" class="text-xs text-ink-subtle">
        This service comes from the provider: only the price can be changed here. Code and name change through the
        provider's change request.
      </p>
      <div>
        <Input
          name="item"
          validation="required|min:3"
          label="Service Name"
          :value="props.services?.item || ''"
          :attributes="{
            readonly: readonly,
            placeholder: 'e.g. X-Ray Scan',
          }"
        />
      </div>

      <div class="grid grid-cols-2 gap-4">
        <Input
          name="itemCode"
          validation="required|max:20"
          label="Item Code"
          :value="props.services?.itemCode || ''"
          :attributes="{
            readonly: readonly,
            placeholder: 'e.g. XR-100',
          }"
        />

        <Input
          name="price"
          validation="required|numeric|min_value:0"
          label="Price ($)"
          type="number"
          :value="props.services?.price || ''"
          :attributes="{
           
            placeholder: '0.00',
            step: '0.01',
            min: '0'
          }"
        />
      </div>

    
    </div>

    <!-- Second Column -->
    <div class="space-y-6">
      <div class="grid grid-cols-2 gap-4">
        <Input
          name="category"
         
          label="Category"
          :value="props.services?.category || ''"
          :attributes="{
            readonly: readonly,
            placeholder: 'e.g. Radiology',
          }"
        />

        <Input
          name="subCategory"
         
          label="Sub Category"
          :value="props.services?.subCategory || ''"
          :attributes="{
            readonly: readonly,
            placeholder: 'e.g. Diagnostic',
          }"
        />
      </div>
      
    

      <div>
        <Textarea
          name="description"
          label="Description"
          validation="max:500"
          :value="props.services?.description || ''"
          :attributes="{
            readonly: readonly,
            placeholder: 'Enter detailed description (max 500 chars)',
            rows: 4
          }"
        />
      </div>
    </div>
  </Form>
</template>

<style scoped>
/* Add custom styles if needed */
</style>